import { agentRequest } from "./agent.js";
export async function chatCompletion(
  { base, key, model },
  { messages, tools },
  signal,
) {
  const response = await agentRequest(
    "chat",
    { base, key, model, messages, tools },
    signal,
  );
  return response.message ?? { role: "assistant", content: response.text };
}
