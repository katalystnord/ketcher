## Context

Replacing an atom by a group such as Boc or Ph means opening the template library and searching for it. Typing the name is faster, and it is how other editors work.

## Goals / Non-Goals

**Goals:**

- Any atom label or library group from the keyboard.

**Non-Goals:**

- Condensed formulas such as `CO2Et` that are not in the library.

## Decisions

### Decision 1: Where a name is both, the bonds decide

`Ac`, `Pr` and `Ts` are elements and groups. An atom with bonds becomes the group, one without bonds the element. `Cn` in this case is copernicium, and `CN` or `cn` the cyano group.

### Decision 2: Groups are placed as the library places them

The result is a contracted functional group that can be expanded.

### Decision 3: Atoms only in the monomer wizard

A contracted group cannot be a part of a new monomer, so the editor takes only elements there. A contracted monomer is not replaced by a label either; its own dialog opens.

## Risks / Trade-offs

- A bonded actinium, praseodymium or tennessine has to be chosen from the periodic table.
