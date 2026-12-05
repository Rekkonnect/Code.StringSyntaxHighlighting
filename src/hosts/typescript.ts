import {
  findJavaScriptLiterals,
  JavaScriptHostAdapter,
  javascriptCallSites,
  TEMPLATE_TAG_NAMES,
} from './javascript';

/**
 * The parser choice for TypeScript: `.tsx` and the `typescriptreact`
 * language id use the `tsx` grammar, `.ts` uses `typescript`.
 *
 * The literal finder is shared with the JavaScript host and does not depend on
 * the grammar; the mapping is kept here for callers that parse a file.
 */
export function typescriptGrammarForLanguageId(languageId: string): string {
  return languageId.toLowerCase() === 'typescriptreact' ? 'tsx' : 'typescript';
}

/** The TypeScript host. `.tsx` shares the literal finder, not the grammar. */
export const typescriptHost: JavaScriptHostAdapter = {
  id: 'typescript',
  languageIds: ['typescript', 'typescriptreact'],
  grammarId: 'typescript',
  commentStyles: ['slash-slash', 'slash-star'],
  annotations: [],
  templateTags: TEMPLATE_TAG_NAMES,
  callSites: javascriptCallSites,
  findLiterals: findJavaScriptLiterals,
  shipped: true,
  grammarForLanguageId: typescriptGrammarForLanguageId,
};
