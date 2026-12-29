## ADDED Requirements

### Requirement: Making a repeating unit from its bonds

The system SHALL let the user make an SRU polymer with the _S-Group tool_ by pointing at the two bonds that lead out of it, SHALL draw its brackets on those bonds, and SHALL keep that placement in KET.

#### Scenario: Two clicks

- **WHEN** the user clicks two bonds with the _S-Group tool_
- **THEN** the atoms between them become an SRU polymer with the label "n" and its brackets on the two bonds
- **AND** the atoms next to it are unchanged, and one undo removes the group

#### Scenario: One drag, or two selected bonds

- **WHEN** the user drags from one bond to the other, or chooses the tool with exactly these two bonds selected
- **THEN** the same group is made

#### Scenario: Two bonds with nothing between them

- **WHEN** no set of atoms is cut off by the two bonds
- **THEN** an error message says so and nothing changes

#### Scenario: The same bond twice

- **WHEN** the user clicks the same bond twice
- **THEN** the S-Group Properties dialog opens for that bond

#### Scenario: Other S-groups

- **WHEN** an S-group is made with the dialog
- **THEN** its brackets are around its atoms, as before
