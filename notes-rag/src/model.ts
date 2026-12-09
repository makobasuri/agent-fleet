// The only network call in this tool: talking to the local model server.
// We refuse any non-local host so notes can never be sent to the cloud.

// Hosts we allow the model request to go to. Anything else is rejected before
// the request is made.
const ALLOWED_HOSTS = new Set([
  'localhost',
  '127.0.0.1',
  '::1',
  'host.docker.internal',
]);

// Default model server URL. Inside the sandbox the host is only reachable via
// host.docker.internal; on the host itself the model server is on 127.0.0.1.
// RAG_MODEL_URL always wins if set.
export function defaultModelUrl(): string {
  if (process.env.RAG_MODEL_URL) return process.env.RAG_MODEL_URL;
  if (process.env.SANDBOX_NAME) return 'http://host.docker.internal:8080/v1';
  return 'http://127.0.0.1:8080/v1';
}

// On the host and in the sandbox the model is registered by its full GGUF path.
export function defaultModelId(): string {
  return (
    process.env.RAG_MODEL_ID ??
    '/home/nai/git-repos/Bonsai-demo/models/bonsai25-gguf/27B/Ternary-Bonsai-2.5-27B-PTQ1_0-mtp.gguf'
  );
}

export interface ChatMessage {
  role: 'system' | 'user';
  content: string;
}

export async function chat(messages: ChatMessage[]): Promise<string> {
  const url = defaultModelUrl();
  const model = defaultModelId();

  const u = new URL(url);
  if (!ALLOWED_HOSTS.has(u.hostname)) {
    throw new Error(`refusing to call non-local model host: ${u.hostname}`);
  }

  const res = await fetch(`${url}/chat/completions`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: 'Bearer local',
    },
    body: JSON.stringify({
      model,
      messages,
      temperature: 0.3,
      max_tokens: 2048,
    }),
  });

  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`model request failed (${res.status}): ${body.slice(0, 300)}`);
  }

  const json: unknown = await res.json().catch(() => ({}));
  const choices = (json as { choices?: Array<{ message?: { content?: string } }> })?.choices;
  const content = choices?.[0]?.message?.content;
  if (typeof content !== 'string' || content.trim() === '') {
    throw new Error('model returned empty content');
  }
  return content;
}
