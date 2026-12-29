## ADDED Requirements

### Requirement: Choosing the bracket type from the toolbar

The system SHALL offer the _S-Group tool_ with square, round and curly brackets in one menu of the left toolbar, and SHALL start new S-groups with the chosen type.

#### Scenario: A repeating unit with round brackets

- **WHEN** the user chooses the tool with round brackets and clicks two bonds
- **THEN** the new SRU polymer has round brackets

#### Scenario: The dialog

- **WHEN** the user chooses the tool with curly brackets and clicks an atom
- **THEN** curly brackets are selected in the S-Group Properties dialog

### Requirement: Changing a repeating unit on the canvas

The system SHALL let the user move the brackets of a repeating unit, change their type and change its label without making the group again. Each change SHALL be a single undoable step.

#### Scenario: Moving a bracket

- **WHEN** the user drags a bracket that is on a bond
- **THEN** it follows the cursor from bond to bond, the other bracket stays, and the group has the atoms between them

#### Scenario: Another group is in the way

- **WHEN** the unit would contain only a part of another S-group
- **THEN** the bracket stays at the nearest bond that it can be on

#### Scenario: Changing the type

- **WHEN** the user clicks a bracket on a bond with an _S-Group tool_ of another type
- **THEN** the group gets that type

#### Scenario: Changing the label

- **WHEN** the user clicks the label of an SRU polymer with a selection tool
- **THEN** the S-Group Properties dialog opens for that group
