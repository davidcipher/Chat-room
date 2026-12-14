export type Message = { id: number; submission_id: string; body: string; created_at: string };
export function validateMessage(value: string): string | null {
  const text = value.trim();
  if (!text) return 'Write a message first.';
  if ([...text].length > 2000) return 'Keep your message under 2,000 characters.';
  return null;
}
export function mergeMessages(previous: Message[], incoming: Message[]): Message[] {
  return [...new Map([...previous, ...incoming].map(message => [message.id, message])).values()].sort((a, b) => a.id - b.id);
}
