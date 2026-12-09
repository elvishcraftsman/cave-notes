---
order: 10
---

# Plugins

"Plugin" means two related things in Cave Notes:

- **A rule in the Plugins menu.** The **Plugins** button in the title bar lists rules that work on the text you are writing, such as tidying the selection or numbering headings. Any rule with `on: { menu: "Name" }` appears there.
- **A package you add and remove as one thing.** A plugin folder can hold rules, templates, export styles, slide themes and starter pages, with a `plugin.yaml` that describes it. Add one from a file and Cave Notes asks before it installs anything.

The pages of this section:

- [The Plugins menu: rules you start from the editor](plugins/menu.md)
- [Making a plugin](plugins/making.md): packaging rules, templates and styles to share
- [Plugins that call outside services](plugins/outside-services.md): reaching a web service through a helper script
- [A rule that installs rules](plugins/installing.md): plugins that set themselves up on first use
