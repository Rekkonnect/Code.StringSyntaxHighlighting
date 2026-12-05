// A bare comment before the template names the embedded language.
export const feedTemplate = /*xml*/ `
  <feed xmlns="http://www.w3.org/2005/Atom">
    <title>Release notes</title>
    <entry>
      <title>Version 1.4</title>
      <link href="https://example.test/releases/1.4" />
    </entry>
  </feed>
`;

// The long form directive is equivalent.
// language=xml
export const emptyFeed: string = '<feed xmlns="http://www.w3.org/2005/Atom" />';
