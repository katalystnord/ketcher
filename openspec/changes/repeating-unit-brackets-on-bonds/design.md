## Context

An SRU polymer is a set of atoms. Its brackets come from the box around them, and they cover neither bond when the unit is drawn at an angle or has side groups.

## Goals / Non-Goals

**Goals:**

- A repeating unit in two clicks, with each bracket on the bond that it cuts.
- No change to S-groups made in any other way.

**Non-Goals:**

- Moving the brackets afterwards, and choosing their type from the toolbar. Both can follow.

## Decisions

### Decision 1: Placement is stored, and is separate from the bracket type

The alternatives were to put the brackets of every SRU polymer on its bonds, which changes existing drawings, or to tie the placement to the bracket type, which #10469 rules out.

### Decision 2: Positions are not stored

The brackets follow from the atoms of the group: they are on the middles of the two bonds that lead out of it. They stay right when the molecule is moved, turned or edited. A group that no longer has two such bonds gets its brackets left and right of its atoms.

### Decision 3: The atoms next to the unit stay as they are

The S-group dialog turns a methyl group next to a new repeating unit into a star atom. Here the user has pointed at the bonds, so what is beyond them is an end group of the polymer.

## Risks / Trade-offs

- `placement` is new in KET, so this is a one-way door. Indigo should learn it for images, Layout and Clean Up.
- One click on a bond no longer opens the dialog, two do.
