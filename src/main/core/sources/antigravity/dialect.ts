/**
 * The tool words of Antigravity CLI sessions for the state core. The parser already maps agy's
 * tool names to the ones the core knows, so only these are listed. PURE TS.
 */
import { mayNeedPermission } from '@shared/tools';
import type { SourceDialect } from '../sessionSource';

const EDIT_TOOLS: ReadonlySet<string> = new Set(['Edit', 'Write']);

export const ANTIGRAVITY_DIALECT: SourceDialect = {
  isEditTool: (name) => EDIT_TOOLS.has(name),
  isDelegationTool: (name) => name === 'Agent',
  isQuestionTool: (name) => name === 'AskUserQuestion',
  // searching the web runs without asking
  mayAskPermission: (name) => name !== 'WebSearch' && mayNeedPermission(name),
  // The records neither show a pending permission nor name the permission mode, and agy may decide
  // by itself (saved rules, auto mode): a wait is only ever guessed, after the longer silence.
  permissionPolicy: () => 'slow'
};
