## Why

In a drawn polymer the brackets of a repeating unit cut the bonds that lead out of it. Ketcher draws a box around the atoms instead, and to make one the user has to select exactly the atoms of the unit first.

## What Changes

- With the _S-Group tool_, a click on each of the two bonds of a repeating unit, or a drag from one to the other, makes an SRU polymer with its brackets on those bonds. Two selected bonds do the same when the tool is chosen.
- Two clicks on the same bond open the S-Group Properties dialog for it, which one click did before.
- KET has an optional `brackets.placement` with the value `bonds`. Groups without it stay as they are.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `templates-and-groups`: making a repeating unit from its bonds, and the placement of its brackets.

## Impact

- **`ketcher-core`**: a new `repeatingUnit` module with the geometry, S-group data, both S-group renderers, KET reader, writer and schema.
- **`ketcher-react`**: the S-group tool and the hit test for S-groups.
- **Indigo**: it does not know `placement`, so the brackets go back around the atoms after Layout and Clean Up, and in exported images.
