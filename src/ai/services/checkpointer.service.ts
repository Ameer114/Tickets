import {
  BaseCheckpointSaver,
  WRITES_IDX_MAP,
  compareWritesSortKeys,
  copyCheckpoint,
  getCheckpointId,
  maxChannelVersion,
  writesSortKey,
  type Checkpoint,
  type CheckpointListOptions,
  type CheckpointMetadata,
  type CheckpointPendingWrite,
  type CheckpointTuple,
  type PendingWrite,
} from "@langchain/langgraph-checkpoint";
import type { RunnableConfig } from "@langchain/core/runnables";
import { prisma } from "@/lib/prisma";

const TASKS_CHANNEL = "__pregel_tasks";

function toBytes(u8: Uint8Array): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(new ArrayBuffer(u8.byteLength));
  out.set(u8);
  return out;
}

export class PrismaCheckpointSaver extends BaseCheckpointSaver {
  private async migratePendingSends(
    checkpoint: Checkpoint,
    threadId: string,
    checkpointNs: string,
    parentCheckpointId: string
  ) {
    const parentWrites = await prisma.aiCheckpointWrite.findMany({
      where: {
        threadId,
        checkpointNs,
        checkpointId: parentCheckpointId,
        channel: TASKS_CHANNEL,
      },
      orderBy: [{ taskPath: "asc" }, { taskId: "asc" }, { idx: "asc" }],
    });

    const pendingSends = await Promise.all(
      parentWrites.map((w) =>
        this.serde.loadsTyped(w.type || "json", new Uint8Array(w.value))
      )
    );

    const mutable = checkpoint as Checkpoint & {
      channel_values: Record<string, unknown>;
      channel_versions: Record<string, number | string>;
    };
    mutable.channel_values ??= {};
    mutable.channel_values[TASKS_CHANNEL] = pendingSends;
    mutable.channel_versions ??= {};
    mutable.channel_versions[TASKS_CHANNEL] =
      Object.keys(mutable.channel_versions).length > 0
        ? maxChannelVersion(...Object.values(mutable.channel_versions))
        : this.getNextVersion(undefined);
  }

  private async loadOrderedPendingWrites(
    threadId: string,
    checkpointNs: string,
    checkpointId: string
  ): Promise<CheckpointPendingWrite[]> {
    const rows = await prisma.aiCheckpointWrite.findMany({
      where: { threadId, checkpointNs, checkpointId },
    });

    const keyed = rows.map((row) => ({
      sortKey: writesSortKey(row.taskPath ?? "", row.taskId, row.idx),
      row,
    }));

    keyed.sort((a, b) => compareWritesSortKeys(a.sortKey, b.sortKey));

    return Promise.all(
      keyed.map(async ({ row }) => [
        row.taskId,
        row.channel,
        await this.serde.loadsTyped(
          row.type || "json",
          new Uint8Array(row.value)
        ),
      ])
    );
  }

  async getTuple(
    config: RunnableConfig
  ): Promise<CheckpointTuple | undefined> {
    const threadId = config.configurable?.thread_id as string | undefined;
    if (!threadId) return undefined;

    const checkpointNs = (config.configurable?.checkpoint_ns as string) ?? "";
    const checkpointId = getCheckpointId(config);

    const row = checkpointId
      ? await prisma.aiCheckpoint.findUnique({
          where: {
            threadId_checkpointNs_checkpointId: {
              threadId,
              checkpointNs,
              checkpointId,
            },
          },
        })
      : await prisma.aiCheckpoint.findFirst({
          where: { threadId, checkpointNs },
          orderBy: [{ checkpointId: "desc" }],
        });

    if (!row) return undefined;

    const deserializedCheckpoint = (await this.serde.loadsTyped(
      row.type || "json",
      new Uint8Array(row.checkpoint)
    )) as Checkpoint;

    if (
      deserializedCheckpoint.v < 4 &&
      row.parentCheckpointId !== null &&
      row.parentCheckpointId !== undefined
    ) {
      await this.migratePendingSends(
        deserializedCheckpoint,
        row.threadId,
        row.checkpointNs,
        row.parentCheckpointId
      );
    }

    const [metadata, pendingWrites] = await Promise.all([
      this.serde.loadsTyped(
        row.type || "json",
        new Uint8Array(row.metadata)
      ) as Promise<CheckpointMetadata>,
      this.loadOrderedPendingWrites(
        row.threadId,
        row.checkpointNs,
        row.checkpointId
      ),
    ]);

    const tuple: CheckpointTuple = {
      config: {
        configurable: {
          thread_id: row.threadId,
          checkpoint_ns: row.checkpointNs,
          checkpoint_id: row.checkpointId,
        },
      },
      checkpoint: deserializedCheckpoint,
      metadata,
      pendingWrites,
    };

    if (row.parentCheckpointId) {
      tuple.parentConfig = {
        configurable: {
          thread_id: row.threadId,
          checkpoint_ns: row.checkpointNs,
          checkpoint_id: row.parentCheckpointId,
        },
      };
    }

    return tuple;
  }

  async *list(
    config: RunnableConfig,
    options?: CheckpointListOptions
  ): AsyncGenerator<CheckpointTuple> {
    const threadId = config.configurable?.thread_id as string | undefined;
    const checkpointNs = config.configurable?.checkpoint_ns as
      | string
      | undefined;
    const checkpointId = config.configurable?.checkpoint_id as
      | string
      | undefined;
    const beforeId = options?.before?.configurable?.checkpoint_id as
      | string
      | undefined;

    const rows = await prisma.aiCheckpoint.findMany({
      where: {
        ...(threadId !== undefined ? { threadId } : {}),
        ...(checkpointNs !== undefined ? { checkpointNs } : {}),
        ...(checkpointId !== undefined ? { checkpointId } : {}),
        ...(beforeId !== undefined ? { checkpointId: { lt: beforeId } } : {}),
      },
      orderBy: [{ checkpointId: "desc" }],
      take: options?.limit ? Math.max(options.limit * 2, options.limit) : undefined,
    });

    let remaining = options?.limit;
    for (const row of rows) {
      const metadata = (await this.serde.loadsTyped(
        row.type || "json",
        new Uint8Array(row.metadata)
      )) as CheckpointMetadata & Record<string, unknown>;

      if (
        options?.filter &&
        !Object.entries(options.filter).every(([k, v]) => metadata[k] === v)
      ) {
        continue;
      }

      if (remaining !== undefined) {
        if (remaining <= 0) break;
        remaining -= 1;
      }

      const [checkpoint, pendingWrites] = await Promise.all([
        this.serde.loadsTyped(
          row.type || "json",
          new Uint8Array(row.checkpoint)
        ) as Promise<Checkpoint>,
        this.loadOrderedPendingWrites(
          row.threadId,
          row.checkpointNs,
          row.checkpointId
        ),
      ]);

      if (checkpoint.v < 4 && row.parentCheckpointId) {
        await this.migratePendingSends(
          checkpoint,
          row.threadId,
          row.checkpointNs,
          row.parentCheckpointId
        );
      }

      const tuple: CheckpointTuple = {
        config: {
          configurable: {
            thread_id: row.threadId,
            checkpoint_ns: row.checkpointNs,
            checkpoint_id: row.checkpointId,
          },
        },
        checkpoint,
        metadata,
        pendingWrites,
      };

      if (row.parentCheckpointId) {
        tuple.parentConfig = {
          configurable: {
            thread_id: row.threadId,
            checkpoint_ns: row.checkpointNs,
            checkpoint_id: row.parentCheckpointId,
          },
        };
      }

      yield tuple;
    }
  }

  async put(
    config: RunnableConfig,
    checkpoint: Checkpoint,
    metadata: CheckpointMetadata
  ): Promise<RunnableConfig> {
    const threadId = config.configurable?.thread_id as string | undefined;
    const checkpointNs = (config.configurable?.checkpoint_ns as string) ?? "";
    const parentCheckpointId =
      (config.configurable?.checkpoint_id as string | undefined) ?? null;

    if (!threadId) {
      throw new Error(
        'Failed to put checkpoint: config.configurable.thread_id is required.'
      );
    }

    const prepared = copyCheckpoint(checkpoint);
    const [[typeCk, bytesCk], [, bytesMeta]] = await Promise.all([
      this.serde.dumpsTyped(prepared),
      this.serde.dumpsTyped(metadata),
    ]);

    await prisma.aiCheckpoint.upsert({
      where: {
        threadId_checkpointNs_checkpointId: {
          threadId,
          checkpointNs,
          checkpointId: checkpoint.id,
        },
      },
      create: {
        threadId,
        checkpointNs,
        checkpointId: checkpoint.id,
        parentCheckpointId,
        type: typeCk,
        checkpoint: toBytes(bytesCk),
        metadata: toBytes(bytesMeta),
      },
      update: {
        parentCheckpointId,
        type: typeCk,
        checkpoint: toBytes(bytesCk),
        metadata: toBytes(bytesMeta),
      },
    });

    return {
      configurable: {
        thread_id: threadId,
        checkpoint_ns: checkpointNs,
        checkpoint_id: checkpoint.id,
      },
    };
  }

  async putWrites(
    config: RunnableConfig,
    writes: PendingWrite[],
    taskId: string,
    taskPath = ""
  ): Promise<void> {
    const threadId = config.configurable?.thread_id as string | undefined;
    const checkpointNs = (config.configurable?.checkpoint_ns as string) ?? "";
    const checkpointId = config.configurable?.checkpoint_id as
      | string
      | undefined;

    if (!threadId || !checkpointId) {
      throw new Error(
        "Failed to putWrites: thread_id and checkpoint_id are required."
      );
    }

    await Promise.all(
      writes.map(async ([channel, value], i) => {
        const idx = WRITES_IDX_MAP[channel] ?? i;
        const [typeVal, bytesVal] = await this.serde.dumpsTyped(value);

        if (idx >= 0) {
          const existing = await prisma.aiCheckpointWrite.findUnique({
            where: {
              threadId_checkpointNs_checkpointId_taskId_idx: {
                threadId,
                checkpointNs,
                checkpointId,
                taskId,
                idx,
              },
            },
            select: { idx: true },
          });
          if (existing) return;
        }

        await prisma.aiCheckpointWrite.upsert({
          where: {
            threadId_checkpointNs_checkpointId_taskId_idx: {
              threadId,
              checkpointNs,
              checkpointId,
              taskId,
              idx,
            },
          },
          create: {
            threadId,
            checkpointNs,
            checkpointId,
            taskId,
            idx,
            channel,
            type: typeVal,
            value: toBytes(bytesVal),
            taskPath,
          },
          update: {
            channel,
            type: typeVal,
            value: toBytes(bytesVal),
            taskPath,
          },
        });
      })
    );
  }

  async deleteThread(threadId: string): Promise<void> {
    await prisma.aiCheckpoint.deleteMany({
      where: { threadId },
    });
  }
}

export const aiCheckpointer = new PrismaCheckpointSaver();
