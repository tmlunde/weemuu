// Real stream-json lines whose keys are not in the order older Claude Code wrote them. Claude
// Code 2.1.333 writes `type` in the middle of the result object (seen live:
// a finished run's reply was saved as "failed"). Every parser reads `.type`, never key order.

/** The result line as Claude Code 2.1.333 wrote it, trimmed. */
export const REORDERED_RESULT =
  '{"duration_api_ms":3287,"stop_reason":"end_turn","session_id":"db455e06-aec1-4d86-8ebf-e0b78d24d5c8","total_cost_usd":0.027116,"permission_denials":[],"terminal_reason":"completed","is_error":false,"num_turns":1,"subtype":"success","result":"I\'m not on any of your servers.","type":"result","duration_ms":3375,"uuid":"f8a9b1d8-6891-48f1-af99-54565c98d561"}';

/** An assistant line with a tool call, `type` last. */
export const REORDERED_ASSISTANT_TOOL =
  '{"message":{"content":[{"input":{"file_path":"/x/deploy/compose.yml"},"name":"Read","id":"toolu_1","type":"tool_use"}]},"session_id":"db455e06-aec1-4d86-8ebf-e0b78d24d5c8","type":"assistant"}';

/** A text delta, `type` last. */
export const REORDERED_DELTA = '{"event":{"delta":{"text":"Hel","type":"text_delta"},"index":0,"type":"content_block_delta"},"session_id":"db455e06-aec1-4d86-8ebf-e0b78d24d5c8","type":"stream_event"}';

/** The init line, `type` last. */
export const REORDERED_INIT = '{"model":"claude-opus-5-5","session_id":"db455e06-aec1-4d86-8ebf-e0b78d24d5c8","subtype":"init","type":"system"}';
