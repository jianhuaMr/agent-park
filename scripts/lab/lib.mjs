/** Where the open app and the snippets for it meet. */
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export const LAB = process.env.AGENT_PARK_LAB || join(tmpdir(), 'agent-park-lab');
