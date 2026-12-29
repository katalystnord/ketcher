## Why

A repeating unit is often drawn too long or too short at first, and its label is rarely "n" for long. Changing either means deleting the group and making it again, or finding the thin line of a bracket to open its dialog. The bracket type has to be chosen in the dialog for each group.

## What Changes

- The _S-Group tool_ gets a menu with the three bracket types. New S-groups get the chosen one.
- A bracket on a bond can be dragged to another bond, with the _S-Group tool_ and with the selection tools.
- With the _S-Group tool_, a click on such a bracket gives the group the type of the tool, or opens the dialog when it has that already.
- A click on the label of an SRU polymer with a selection tool opens the dialog.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `templates-and-groups`: choosing the bracket type from the toolbar, and changing a repeating unit on the canvas.

## Impact

- **`ketcher-core`**: one new operation that gives an S-group other atoms, and the area of its label.
- **`ketcher-react`**: the S-group tool, the selection tools, the hit test, the left toolbar with two icons, and the locale files.
- **Integrators**: the button is now a menu with the id `sgroups`, and `sgroup` is its first item with the same id, shortcut and behavior. The two new items can be hidden as `sgroup-parenthetic` and `sgroup-curly`.
