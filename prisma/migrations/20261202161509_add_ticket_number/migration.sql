/*
  Warnings:

  - A unique constraint covering the columns `[projectId,ticketNumber]` on the table `Ticket` will be added. If there are existing duplicate values, this will fail.
  - Added the required column `ticketNumber` to the `Ticket` table without a default value. This is not possible if the table is not empty.

*/
-- AlterTable
ALTER TABLE "Project" ADD COLUMN     "ticketCounter" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "Ticket" ADD COLUMN     "ticketNumber" INTEGER NOT NULL;

-- CreateIndex
CREATE UNIQUE INDEX "Ticket_projectId_ticketNumber_key" ON "Ticket"("projectId", "ticketNumber");
