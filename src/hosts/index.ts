import { elixirHost } from './elixir';
import { goHost } from './go';
import { HostAdapter } from './types';
import { javaHost } from './java';
import { javascriptHost } from './javascript';
import { kotlinHost } from './kotlin';
import { pythonHost } from './python';
import { rubyHost } from './ruby';
import { rustHost } from './rust';
import { typescriptHost } from './typescript';

/** Every host adapter. */
export const allHosts: readonly HostAdapter[] = [
  javaHost,
  kotlinHost,
  pythonHost,
  rubyHost,
  javascriptHost,
  typescriptHost,
  goHost,
  rustHost,
  elixirHost,
];

export type { CommentStyle, HostAdapter, HostLiteral, CallSiteRule } from './types';

/** Only the hosts that are complete and exposed. */
export const shippedHosts: readonly HostAdapter[] = allHosts.filter((host) => host.shipped);

/** The hosts the registry exposes: shipped ones only. */
export const hosts: readonly HostAdapter[] = shippedHosts;

/** Finds a host by VS Code language id, shipped hosts only. */
export function findHostByLanguageId(languageId: string): HostAdapter | undefined {
  const normalized = languageId.toLowerCase();
  return hosts.find((host) => host.languageIds.some((id) => id.toLowerCase() === normalized));
}

/** Finds a host by id, whether or not it is shipped. */
export function findHostStub(id: string): HostAdapter | undefined {
  return allHosts.find((host) => host.id === id);
}
