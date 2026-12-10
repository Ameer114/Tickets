import "dotenv/config";
import { config } from "dotenv";
import { ChatGroq } from "@langchain/groq";

// Explicitly load Next.js environment file
config({ path: ".env.local" });

const model = new ChatGroq({
  apiKey: process.env.GROQ_API_KEY,
  model: process.env.GROQ_MODEL || "openai/gpt-oss-20b",
  temperature: 0,
});

async function testGroq() {
  const response = await model.invoke([
    {
      role: "user",
      content:
        "Explain what a project management AI agent does in one sentence.",
    },
  ]);

  console.log("Groq response:", response.content);
}

testGroq().catch(console.error);