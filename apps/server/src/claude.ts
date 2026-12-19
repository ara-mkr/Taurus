import Anthropic from '@anthropic-ai/sdk';
import { store } from './store.ts';
import type { Turn } from './ai.ts';

export const claudeReady = () => Boolean(store.secret('ANTHROPIC_API_KEY'));

// One client per key, so its connection stays open between questions (owner, November 16, 2026: "it should reply fast").
let client: { key: string; c: Anthropic } | undefined;
const clientFor = (key: string) => (client?.key === key ? client : (client = { key, c: new Anthropic({ apiKey: key }) })).c;

// The fast model for a simple turn ("hi", "what's 15% of 80"); everything else stays on the model you chose.
export const FAST_CLAUDE = 'claude-haiku-5-5';

export async function askClaude(system: string, turns: Turn[], effort: 'low' | 'medium' = 'medium', model = 'claude-opus-5-5', onText?: (delta: string) => void, simple = false): Promise<string> {
  const chosen = simple ? FAST_CLAUDE : model || 'claude-opus-5-5';
  // Server-side fallback reroutes a safety decline to another model inside the same call. Haiku has none.
  const fallback = chosen === FAST_CLAUDE ? {} : { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' };
  const params = {
    model: chosen,
    max_tokens: 16000,
    system,
    messages: turns.map(turn => {
      const image = turn.image && turn.image.match(/^data:(image\/[a-z]+);base64,(.+)$/);
      return { role: turn.role, content: image ? [{ type: 'image', source: { type: 'base64', media_type: image[1], data: image[2] } }, { type: 'text', text: turn.text }] : turn.text };
    }),
    output_config: { effort: simple ? 'low' : effort },
    ...fallback,
  } as unknown as Anthropic.Beta.Messages.MessageCreateParamsStreaming;
  // Streamed, so the first words show while the rest is written.
  const stream = clientFor(store.secret('ANTHROPIC_API_KEY') ?? '').beta.messages.stream(params);
  if (onText) stream.on('text', delta => onText(delta));
  const response = await stream.finalMessage();
  if (response.stop_reason === 'refusal') return 'Claude declined to answer that.';
  return response.content.flatMap(block => block.type === 'text' ? [block.text] : []).join('\n').trim();
}

// ---------- Tools the model calls directly (December 19, 2026) ----------
// The owner: "bridge the gap" with the top agents. Claude now calls Taurus's tools through the Messages API's own
// tool use instead of writing <tool> lines into its text, so a call can't be mangled or half-written, it can make many
// calls at once, and its thinking between calls is kept (preserved thinking): each reply's full content goes back
// unchanged on the next request (turn.raw), which the API requires for thinking blocks.
export interface ClaudeToolSpec { name: string; description: string; parameters: Record<string, unknown> }
export interface ClaudeCall { id: string; name: string; args: Record<string, unknown> }
const safeId = (id: string) => id.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64) || 'call';

export function claudeMessages(turns: Turn[]): Anthropic.Beta.BetaMessageParam[] {
  return turns.map((turn): Anthropic.Beta.BetaMessageParam => {
    if (turn.role === 'assistant') {
      if (turn.raw?.from === 'anthropic') return { role: 'assistant', content: turn.raw.content as Anthropic.Beta.BetaContentBlockParam[] };
      if (turn.calls?.length) return { role: 'assistant', content: [
        ...(turn.say ? [{ type: 'text' as const, text: turn.say }] : []),
        ...turn.calls.map(c => ({ type: 'tool_use' as const, id: safeId(c.id), name: c.name, input: c.args })),
      ] };
      return { role: 'assistant', content: turn.text || '…' };
    }
    const image = turn.image?.match(/^data:(image\/(?:jpeg|png|webp|gif));base64,(.+)$/);
    const imageBlock = image ? { type: 'image' as const, source: { type: 'base64' as const, media_type: image[1] as 'image/jpeg', data: image[2] } } : undefined;
    if (turn.results?.length) return { role: 'user', content: [
      ...turn.results.map(r => ({
        type: 'tool_result' as const, tool_use_id: safeId(r.id), is_error: r.error || undefined,
        content: imageBlock && r.id === turn.imageFor ? [imageBlock, { type: 'text' as const, text: r.content }] : r.content,
      })),
      ...(turn.note ? [{ type: 'text' as const, text: turn.note }] : []),
    ] };
    return { role: 'user', content: imageBlock ? [imageBlock, { type: 'text', text: turn.text }] : turn.text };
  });
}

export async function askClaudeTools(system: string, turns: Turn[], tools: ClaudeToolSpec[], effort: 'low' | 'medium' | 'high', model = 'claude-opus-5-5', onText?: (delta: string) => void): Promise<{ text: string; calls: ClaudeCall[]; raw: unknown; stop: string }> {
  const chosen = model || 'claude-opus-5-5';
  const fallback = chosen === FAST_CLAUDE ? {} : { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' };
  const params = {
    model: chosen,
    max_tokens: 32000,
    // The tool list and the long system prompt stay the same between rounds, so they are cached.
    cache_control: { type: 'ephemeral' },
    system,
    messages: claudeMessages(turns),
    tools: tools.map(t => ({ name: t.name, description: t.description.slice(0, 4000), input_schema: t.parameters, eager_input_streaming: true })),
    tool_choice: { type: 'auto' },
    output_config: { effort },
    ...fallback,
  } as unknown as Anthropic.Beta.Messages.MessageCreateParamsStreaming;
  const stream = clientFor(store.secret('ANTHROPIC_API_KEY') ?? '').beta.messages.stream(params);
  if (onText) stream.on('text', delta => onText(delta));
  const response = await stream.finalMessage();
  if (response.stop_reason === 'refusal') return { text: 'Claude declined to do that.', calls: [], raw: undefined, stop: 'refusal' };
  const text = response.content.flatMap(b => b.type === 'text' ? [b.text] : []).join('\n').trim();
  // A reply cut off by max_tokens may hold a half-written call: those are not run.
  const calls = response.stop_reason === 'max_tokens' ? [] : response.content.flatMap(b => {
    if (b.type !== 'tool_use') return [];
    const input = b.input && typeof b.input === 'object' && !Array.isArray(b.input) ? b.input as Record<string, unknown> : undefined;
    return [{ id: b.id, name: b.name, args: input ?? { __invalid: true } }];
  });
  return { text, calls, raw: response.content, stop: response.stop_reason ?? '' };
}
