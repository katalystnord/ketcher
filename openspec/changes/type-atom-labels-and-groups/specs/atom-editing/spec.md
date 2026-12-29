## ADDED Requirements

### Requirement: Typing an atom label or a functional group

The system SHALL let the user type what an atom is: an element with its isotope, charge and hydrogens (`13C`, `O-`, `NH3+`), or the name of a functional group (`Ph`, `Boc`). Where a group and an element share a name (`Ac`, `Pr`, `Ts`), an atom with bonds becomes the group, and an atom without bonds the element.

#### Scenario: Typing a group over an atom

- **WHEN** the pointer is over an atom and the user presses `Enter`, types `Boc` and applies
- **THEN** that atom is replaced by the contracted functional group, attached by the bonds the atom had, as a single undoable step

#### Scenario: Unknown text

- **WHEN** the typed text is neither an element nor a functional group
- **THEN** the field shows an error and the label cannot be applied
