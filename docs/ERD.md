# QueueSmart — Database Design (ER Diagram)

## Diagram

<img src="ERD.svg" alt="QueueSmart entity relationship diagram" width="100%">

![QueueSmart ERD](ERD.svg)

## Relationships

| From | To | Cardinality | Foreign key |
|---|---|---|---|
| UserCredentials | UserProfile | 1 : 1 | `UserProfile.userId` |
| UserCredentials | QueueEntry | 1 : N | `QueueEntry.userId` |
| UserCredentials | NotificationHistory | 1 : N | `NotificationHistory.userId` |
| Service | Queue | 1 : N | `Queue.serviceId` |
| Queue | QueueEntry | 1 : N | `QueueEntry.queueId` |

## Tables & keys

| Table | Primary key | Foreign keys / constraints |
|---|---|---|
| **UserCredentials** | `id` (UUID) | `email` UNIQUE; `password` (bcrypt hash); `role` ('user' / 'admin') |
| **UserProfile** | `id` (UUID) | `userId` → UserCredentials (UNIQUE, 1:1); fullName, email, contactInfo, preferences |
| **Service** | `id` (INTEGER) | name, description, duration, priority, maxSize, open, date, time |
| **Queue** | `id` (INTEGER) | `serviceId` → Service; status (open/closed); createdDate |
| **QueueEntry** | `id` (UUID) | `queueId` → Queue; `userId` → UserCredentials; position, estimatedWaitTime, queueDate, queueTime, status |
| **NotificationHistory** | `id` (INTEGER) | `userId` → UserCredentials; type, message, status, timestamp, service, outcome, wait, date |

## Mermaid source (renders on GitHub)

```mermaid
erDiagram
    UserCredentials ||--o| UserProfile : "has (userId)"
    UserCredentials ||--o{ QueueEntry : "joins (userId)"
    UserCredentials ||--o{ NotificationHistory : "receives (userId)"
    Service ||--o{ Queue : "has (serviceId)"
    Queue ||--o{ QueueEntry : "contains (queueId)"

    UserCredentials {
        uuid id PK
        string email UK
        string password
        string role
    }
    UserProfile {
        uuid id PK
        uuid userId FK
        string fullName
        string email
        string contactInfo
        string preferences
    }
    Service {
        int id PK
        string name
        string description
        int duration
        string priority
    }
    Queue {
        int id PK
        int serviceId FK
        string status
        datetime createdDate
    }
    QueueEntry {
        uuid id PK
        int queueId FK
        uuid userId FK
        string service
        int position
        string status
    }
    NotificationHistory {
        int id PK
        uuid userId FK
        string type
        string message
        string status
        datetime timestamp
    }
```

The associations are defined in `tables/index.js` (Sequelize `hasOne` / `hasMany` / `belongsTo`).
