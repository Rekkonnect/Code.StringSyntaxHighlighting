# Showcase

A self-contained C# project used for screenshots, manual QA and the integration
test. It references nothing outside this folder.

```powershell
dotnet build StringSyntaxShowcase.csproj
```

The C# literals are ordinary raw strings whose properties are annotated with
`StringSyntaxAttribute`. `QuizShowcase.yaml` names its JSON schema in a modeline;
the schema declares `instructions` and the question prompts as markdown, which the
colorizer highlights through the Red Hat YAML language server.

`PlainShowcase.cs` deliberately has no `StringSyntax` attribute. The integration
test uses it to prove that an unannotated string stays plain.

The screenshot tool (`npm run screenshots`) starts VS Code on a separate Windows
desktop that is not the active one. It opens this folder, waits until the
colorizer has highlighted each entry in `test/screenshots/catalog.ts`, and
captures the window into `docs/screenshots/`. The entries cover every
`*Showcase.cs` file, the embedded host and target files, `QuizShowcase.yaml` and
`embedded/LessonShowcase.yaml`.
