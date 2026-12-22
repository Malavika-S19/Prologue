# General Website Features API Documentation

## 1. Overview

This module provides APIs for four general website features in Prologue – The Reading Club:

- Daily Thoughts
- User Favourites
- Literary Calendar
- Contact Messages

**Base URL:** `/api/general-features`

> Note: This base URL assumes that `generalFeaturesRoutes.js` will be mounted at `/api/general-features` in `server.js`. Confirm the final path after backend integration.

All request and response bodies use JSON.

## 2. Authentication and Access Control

| Access level | Permissions |
|---|---|
| Public | View daily thoughts and literary calendar events; submit contact messages |
| Authenticated user | View, add, and remove personal favourites |
| Admin | Create, update, and deactivate daily thoughts; manage literary calendar events; view and update contact messages |

Protected routes use the shared `authenticate` middleware. Admin routes additionally use `allowRoles("admin")`.

## 3. Daily Thoughts APIs

Daily thoughts allow administrators to publish and manage daily literary thoughts. Public users can view active thoughts.

### 3.1 Get All Daily Thoughts

- **Method:** GET
- **Endpoint:** `/thoughts`
- **Access:** Public

**Optional query parameter:**

| Parameter | Description |
|---|---|
| `date` | Filter thoughts by a specific date |

**Example request:**

`GET /api/general-features/thoughts?date=2026-12-23`

**Success response (200):**

```json
{
  "success": true,
  "count": 1,
  "data": [
    {
      "id": 1,
      "thought_text": "Example daily thought",
      "author": "Example Author",
      "thought_date": "2026-12-23",
      "is_active": 1
    }
  ]
}
```

Only active thoughts are returned, ordered by thought date in descending order.

### 3.2 Get Daily Thought by ID

- **Method:** GET
- **Endpoint:** `/thoughts/:id`
- **Access:** Public

**Example request:**

`GET /api/general-features/thoughts/1`

**Success response (200):**

```json
{
  "success": true,
  "data": {
    "id": 1,
    "thought_text": "Example daily thought",
    "author": "Example Author",
    "thought_date": "2026-12-23",
    "is_active": 1
  }
}
```

**Possible errors:**

- `400` – Invalid thought ID.
- `404` – Daily thought not found.
- `500` – Failed to retrieve daily thought.

### 3.3 Create Daily Thought

- **Method:** POST
- **Endpoint:** `/thoughts`
- **Access:** Admin only

**Request body:**

```json
{
  "thought_text": "Example daily thought",
  "author": "Example Author",
  "thought_date": "2026-12-23"
}
```

**Validation rules:**

- `thought_text` is required and must be a non-empty string.
- `author` is optional and must be a string or null.
- `thought_date` is required and must be a valid date in `YYYY-MM-DD` format.
- Only one thought can exist for each date.

**Success response (201):**

```json
{
  "success": true,
  "message": "Daily thought created successfully.",
  "data": {
    "id": 1
  }
}
```

**Possible errors:**

- `400` – Invalid request body or field values.
- `409` – A thought already exists for this date.
- `500` – Failed to create daily thought.

### 3.4 Update Daily Thought

- **Method:** PUT
- **Endpoint:** `/thoughts/:id`
- **Access:** Admin only

**Request body:**

```json
{
  "thought_text": "Updated daily thought",
  "author": "Updated Author",
  "thought_date": "2026-12-23"
}
```

All three fields are validated using the same rules as the create endpoint. The thought must already exist and be active.

**Success response (200):**

```json
{
  "success": true,
  "message": "Daily thought updated successfully."
}
```

**Possible errors:**

- `400` – Invalid ID or request body.
- `404` – Daily thought not found.
- `409` – A thought already exists for the specified date.
- `500` – Failed to update daily thought.

### 3.5 Deactivate Daily Thought

- **Method:** DELETE
- **Endpoint:** `/thoughts/:id`
- **Access:** Admin only

This endpoint performs a **soft delete**. It sets `is_active` to `FALSE` instead of permanently deleting the record.

**Success response (200):**

```json
{
  "success": true,
  "message": "Daily thought deactivated successfully."
}
```

**Possible errors:**

- `400` – Invalid thought ID.
- `404` – Daily thought not found.
- `500` – Failed to deactivate daily thought.

## 4. User Favourites APIs

Authenticated users can save books and daily thoughts to their personal favourites.

Supported favourite types:

- `book`
- `thought`

### 4.1 Get User Favourites

- **Method:** GET
- **Endpoint:** `/favourites`
- **Access:** Authenticated users

**Optional query parameter:**

| Parameter | Description |
|---|---|
| `type` | Filter by `book` or `thought` |

**Example requests:**

`GET /api/general-features/favourites`

`GET /api/general-features/favourites?type=book`

**Success response (200):**

```json
{
  "success": true,
  "count": 1,
  "data": [
    {
      "id": 1,
      "user_id": 5,
      "favourite_type": "book",
      "favourite_id": 10,
      "book_title": "Example Book",
      "book_author": "Example Author",
      "book_cover": "https://example.com/cover.jpg",
      "thought_text": null,
      "thought_author": null,
      "thought_date": null
    }
  ]
}
```

The returned fields depend on whether the favourite is a book or a thought. Favourites are ordered by creation date in descending order.

**Possible errors:**

- `400` – Invalid favourite type.
- `401` – Authentication required.
- `500` – Failed to retrieve favourites.

### 4.2 Add Favourite

- **Method:** POST
- **Endpoint:** `/favourites`
- **Access:** Authenticated users

**Request body (book):**

```json
{
  "favourite_type": "book",
  "favourite_id": 10
}
```

**Request body (daily thought):**

```json
{
  "favourite_type": "thought",
  "favourite_id": 1
}
```

**Validation rules:**

- `favourite_type` must be `book` or `thought`.
- `favourite_id` must be a positive safe integer.
- The referenced book or active daily thought must exist.
- A user cannot add the same favourite more than once.

**Success response (201):**

```json
{
  "success": true,
  "message": "Favourite added successfully.",
  "data": {
    "id": 1
  }
}
```

**Possible errors:**

- `400` – Invalid favourite type or ID.
- `401` – Authentication required.
- `404` – The book or thought was not found.
- `409` – This item is already in your favourites.
- `500` – Failed to add favourite.

### 4.3 Remove Favourite

- **Method:** DELETE
- **Endpoint:** `/favourites`
- **Access:** Authenticated users

**Request body:**

```json
{
  "favourite_type": "book",
  "favourite_id": 10
}
```

**Success response (200):**

```json
{
  "success": true,
  "message": "Favourite removed successfully."
}
```

The operation only removes a favourite belonging to the authenticated user.

**Possible errors:**

- `400` – Invalid favourite type or ID.
- `401` – Authentication required.
- `404` – Favourite not found.
- `500` – Failed to remove favourite.

## 5. Literary Calendar APIs

The Literary Calendar stores literary events such as author birthdays, book anniversaries, and other literary occasions.

Supported event types:

- `author_birthday`
- `book_anniversary`
- `literary_event`
- `other`

### 5.1 Get All Calendar Events

- **Method:** GET
- **Endpoint:** `/calendar`
- **Access:** Public

**Optional query parameters:**

| Parameter | Description |
|---|---|
| `startDate` | Return events on or after this date |
| `endDate` | Return events on or before this date |

Both dates must use `YYYY-MM-DD` format. If both are provided, `startDate` cannot be later than `endDate`.

**Example request:**

`GET /api/general-features/calendar?startDate=2026-12-01&endDate=2026-12-31`

**Success response (200):**

```json
{
  "success": true,
  "count": 1,
  "data": [
    {
      "id": 1,
      "title": "Example Literary Event",
      "description": "An example calendar event.",
      "event_date": "2026-12-23",
      "event_type": "literary_event"
    }
  ]
}
```

Events are ordered by event date in ascending order.

**Possible errors:**

- `400` – Invalid date format or start date after end date.
- `500` – Failed to retrieve calendar events.

### 5.2 Get Calendar Event by ID

- **Method:** GET
- **Endpoint:** `/calendar/:id`
- **Access:** Public

**Example request:**

`GET /api/general-features/calendar/1`

**Success response (200):**

```json
{
  "success": true,
  "data": {
    "id": 1,
    "title": "Example Literary Event",
    "description": "An example calendar event.",
    "event_date": "2026-12-23",
    "event_type": "literary_event"
  }
}
```

**Possible errors:**

- `400` – Invalid calendar event ID.
- `404` – Calendar event not found.
- `500` – Failed to retrieve calendar event.

### 5.3 Create Calendar Event

- **Method:** POST
- **Endpoint:** `/calendar`
- **Access:** Admin only

**Request body:**

```json
{
  "title": "Example Literary Event",
  "description": "An example calendar event.",
  "event_date": "2026-12-23",
  "event_type": "literary_event"
}
```

**Validation rules:**

- `title` is required and must be a non-empty string.
- `event_date` is required and must be a valid `YYYY-MM-DD` date.
- `description` is optional and must be a string or null.
- `event_type` must be one of the supported event types.
- If `event_type` is omitted, it defaults to `other`.

**Success response (201):**

```json
{
  "success": true,
  "message": "Calendar event created successfully.",
  "data": {
    "id": 1
  }
}
```

**Possible errors:**

- `400` – Invalid request body or field values.
- `500` – Failed to create calendar event.

### 5.4 Update Calendar Event

- **Method:** PUT
- **Endpoint:** `/calendar/:id`
- **Access:** Admin only

**Request body:**

```json
{
  "title": "Updated Literary Event",
  "description": "Updated event description.",
  "event_date": "2026-12-24",
  "event_type": "book_anniversary"
}
```

The request requires a title and valid event date. Description is optional. If event type is omitted, it defaults to `other`.

**Success response (200):**

```json
{
  "success": true,
  "message": "Calendar event updated successfully."
}
```

**Possible errors:**

- `400` – Invalid ID or request body.
- `404` – Calendar event not found.
- `500` – Failed to update calendar event.

### 5.5 Delete Calendar Event

- **Method:** DELETE
- **Endpoint:** `/calendar/:id`
- **Access:** Admin only

This endpoint permanently deletes the calendar event.

**Success response (200):**

```json
{
  "success": true,
  "message": "Calendar event deleted successfully."
}
```

**Possible errors:**

- `400` – Invalid calendar event ID.
- `404` – Calendar event not found.
- `500` – Failed to delete calendar event.

## 6. Contact Messages APIs

The Contact Messages feature allows visitors to send messages to the website administrators. Administrators can retrieve messages and update their status.

Supported statuses:

- `new`
- `read`
- `replied`
- `closed`

### 6.1 Submit Contact Message

- **Method:** POST
- **Endpoint:** `/contact`
- **Access:** Public

**Request body:**

```json
{
  "name": "Example User",
  "email": "user@example.com",
  "subject": "Website Feedback",
  "message": "I would like to share some feedback."
}
```

**Validation rules:**

- All four fields are required and must be non-empty strings.
- Name cannot exceed 150 characters.
- Email cannot exceed 255 characters and must match the basic email format validation.
- Subject cannot exceed 255 characters.
- Message must be a non-empty string.

**Success response (201):**

```json
{
  "success": true,
  "message": "Your message has been submitted successfully.",
  "data": {
    "id": 1
  }
}
```

**Possible errors:**

- `400` – Missing or invalid required fields.
- `500` – Failed to submit your message.

### 6.2 Get All Contact Messages

- **Method:** GET
- **Endpoint:** `/contact`
- **Access:** Admin only

**Optional query parameter:**

| Parameter | Description |
|---|---|
| `status` | Filter messages by `new`, `read`, `replied`, or `closed` |

**Example request:**

`GET /api/general-features/contact?status=new`

**Success response (200):**

```json
{
  "success": true,
  "count": 1,
  "data": [
    {
      "id": 1,
      "user_id": null,
      "name": "Example User",
      "email": "user@example.com",
      "subject": "Website Feedback",
      "message": "I would like to share some feedback.",
      "status": "new"
    }
  ]
}
```

Messages are ordered by creation date in descending order.

**Possible errors:**

- `400` – Invalid contact message status.
- `401` – Authentication required.
- `500` – Failed to retrieve contact messages.

### 6.3 Update Contact Message Status

- **Method:** PATCH
- **Endpoint:** `/contact/:id/status`
- **Access:** Admin only

**Request body:**

```json
{
  "status": "read"
}
```

The status must be one of `new`, `read`, `replied`, or `closed`.

**Success response (200):**

```json
{
  "success": true,
  "message": "Contact message status updated successfully."
}
```

**Possible errors:**

- `400` – Invalid contact message ID or status.
- `401` – Authentication required.
- `404` – Contact message not found.
- `500` – Failed to update contact message status.

## 7. Database Tables

This module uses the following tables in the shared `prologue_db` database:

| Table | Purpose |
|---|---|
| `daily_thoughts` | Stores daily thoughts, authors, dates, and active status |
| `user_favourites` | Stores users' favourite books and daily thoughts |
| `literary_calendar` | Stores literary calendar events |
| `contact_messages` | Stores messages submitted through the contact form |

The `user_favourites` table uses `user_id` to reference `users(id)`. Its `favourite_id` identifies either a book or a daily thought, depending on `favourite_type`; the model validates that the referenced item exists before adding it.

## 8. Implementation Notes

- SQL queries use parameterized statements through the shared MySQL connection.
- Daily thought deactivation is a soft delete using `is_active = FALSE`.
- Calendar event deletion is permanent.
- Favourites are scoped to the authenticated user.
- Duplicate favourites are prevented by the database unique constraint.
- A unique constraint on `thought_date` prevents multiple daily thoughts for the same date.
- Contact messages can be submitted without an authenticated account.

**Important implementation details:**

- The public contact submission route does not apply `authenticate`. Therefore, `req.user?.id` will normally be null unless optional authentication is provided elsewhere.
- The daily thoughts list endpoint passes the optional `date` query parameter directly to the model; the controller does not currently validate its date format.
- Inactive daily thoughts are excluded from public retrieval and cannot be added as new favourites.
- The examples in this document are illustrative. Actual returned fields depend on the database rows and SQL query.

## 9. Testing Status

The code has passed JavaScript syntax checks. Full database-operation and authenticated API testing should be completed after the routes are integrated into the main Express application.

The assumed base path `/api/general-features` must also be confirmed after integration.

