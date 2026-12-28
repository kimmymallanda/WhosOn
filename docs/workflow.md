# How WhosOn works

A language model reads and writes messages. Code decides who is legal. The workflows run in n8n and currently use test mode.

```mermaid
flowchart TD
    A[Captain sets up the season:<br/>team roster and league schedule] --> B[Monday: each player is emailed<br/>Can you play?]
    B --> C[Claude reads plain-language replies]
    C -->|Unclear| D[One follow-up question]
    D --> C
    C -->|Clear| E[Availability saved]
    E --> F[Lineup planner]
    R[Rules checker:<br/>ALTA lineup rules in code] --> F
    H[Past results from<br/>scorecard photos] --> R
    F --> G[Thursday: captain gets a summary<br/>and a suggested lineup]
    G --> I[Captain decides and publishes<br/>on the ALTA site]
    I --> J{Player drops out?}
    J -->|Yes| K[Every eligible backup is emailed,<br/>captain copied]
    K --> L[First clear yes gets the spot]
    L --> M[Captain is told and updates ALTA]
    J -->|No| N[Match is played]
    M --> N
    N --> O[Captain emails the scorecard<br/>and confirms what was read]
    O --> H
```
