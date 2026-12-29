## Context

This builds on brackets that are on bonds. Those follow from the atoms of the group, so moving a bracket is the same as giving the group other atoms.

## Goals / Non-Goals

**Goals:**

- Direct changes to a repeating unit on the canvas, each as one undoable step.

**Non-Goals:**

- Moving the brackets of groups that have them around their atoms.

## Decisions

### Decision 1: The group is changed, not replaced

Deleting the group and making another would lose its id, label and other data, and its place among nested groups. One operation, `SGroupAtomsReplace`, changes the atoms and the hierarchy together, since an action would order separate operations by priority.

### Decision 2: A dragged bracket is always on a bond

It goes to the nearest bond that it can be on, so it can be let go anywhere. Bonds are left out when the unit would overlap a part of another group.

### Decision 3: A bond keeps its middle

With a selection tool a bracket is picked up only close to it, so that the bond under it can still be selected beside it.

## Risks / Trade-offs

- The S-group button opens a menu like its neighbors do, so its screenshots change.
