// Agents link records org-relative (/lightning/r/...), or with the https://salesforce.rel prefix the platform's
// prompt suggests for relative links (markdown links are stripped, bare addresses get through). Both open on My Domain.
const REL = "https://salesforce.rel/";

export function orgHref(href: string | undefined, myDomain: string): string | undefined {
  if (href?.startsWith(REL)) return `${myDomain}/${href.slice(REL.length)}`;
  return href?.startsWith("/") ? `${myDomain}${href}` : href;
}
