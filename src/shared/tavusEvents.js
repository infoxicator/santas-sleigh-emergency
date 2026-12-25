// Pure helpers for Tavus CVI app-messages (Daily `app-message` events).
export function parseTavusEvent(data) {
  if (!data || typeof data !== 'object') return null;
  const type = data.event_type || '';
  const p = data.properties || {};
  if (type === 'conversation.tool_call' || type === 'conversation.perception_tool_call') {
    return { kind: 'tool', toolCallId: p.tool_call_id || null, name: p.name, args: p.arguments, perception: type.includes('perception') };
  }
  if (/started_speaking$/.test(type)) return { kind: 'speaking', role: p.role || (type.includes('replica') ? 'replica' : 'user'), on: true };
  if (/stopped_speaking$/.test(type)) return { kind: 'speaking', role: p.role || (type.includes('replica') ? 'replica' : 'user'), on: false };
  if (type === 'conversation.utterance') return { kind: 'utterance', role: p.role, text: p.speech || p.text || '' };
  return { kind: 'other', type };
}

export function toolResultMessage(conversationId, toolCallId, output, ok = true) {
  return {
    message_type: 'conversation',
    event_type: 'conversation.tool_result',
    conversation_id: conversationId,
    properties: { tool_call_id: toolCallId, output: String(output).slice(0, 3000), status: ok ? 'success' : 'error' }
  };
}
