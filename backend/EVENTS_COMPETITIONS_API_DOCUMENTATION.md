# Events & Competitions API Documentation

## 1. Overview

This module provides APIs for managing events, event registrations, competitions, competition entries and competition results.

### Base paths

- Events: `/api/events`
- Competitions: `/api/competitions`

These prefixes assume the corresponding routers are mounted in `server.js`. Confirm the final paths after integration.

### Authentication

- **Public:** No authentication required.
- **Authenticated:** A valid login is required.
- **Admin:** A valid login and admin role are required.

All request and response bodies use JSON.

---

# 2. Events APIs

## 2.1 Get All Events

**Endpoint:** `GET /api/events`

**Access:** Public

**Description:** Retrieves all events ordered by start date.

**Success Response (200):**

```json
{
  "success": true,
  "count": 1,
  "data": [
    {
      "id": 1,
      "title": "Reading Club Meetup",
      "description": "A book discussion event",
      "event_type": "meetup",
      "location": "Library Hall",
      "status": "upcoming"
    }
  ]
}
```

The actual records also include the remaining database columns.

## 2.2 Get Event by ID

**Endpoint:** `GET /api/events/:id`

**Access:** Public

**Description:** Retrieves an event using its ID.

**Example:** `GET /api/events/1`

**Success Response (200):**

```json
{
  "success": true,
  "data": {
    "id": 1,
    "title": "Reading Club Meetup",
    "status": "upcoming"
  }
}
```

**Possible Errors:**

- `400` – Invalid event ID.
- `404` – Event not found.

## 2.3 Create Event

**Endpoint:** `POST /api/events`

**Access:** Admin

**Description:** Creates a new event.

**Request Body:**

```json
{
  "title": "Reading Club Meetup",
  "description": "A book discussion event",
  "event_type": "meetup",
  "location": "Library Hall",
  "start_date": "2027-01-15T10:00:00Z",
  "end_date": "2027-01-15T12:00:00Z",
  "registration_deadline": "2027-01-14T18:00:00Z",
  "capacity": 50
}
```

**Required fields:**
- `title`
- `start_date`
- `end_date`

**Optional fields:**
- `description`
- `event_type`
- `location`
- `registration_deadline`
- `capacity`

**Success Response (201):**

```json
{
  "success": true,
  "message": "Event created successfully",
  "data": {
    "id": 1
  }
}
```

**Validation Rules:**

- Title is required and cannot exceed 255 characters.
- End date must be after start date.
- Registration deadline must be on or before the start date.
- Capacity must be a positive integer or null.
- Description, event type and location must be strings or null.

## 2.4 Update Event

**Endpoint:** `PUT /api/events/:id`

**Access:** Admin

**Description:** Updates an existing event. This endpoint uses full-replacement-style input: title, start date and end date must be supplied again.

**Request Body:**

```json
{
  "title": "Updated Reading Club Meetup",
  "description": "Updated event description",
  "event_type": "meetup",
  "location": "Main Library",
  "start_date": "2027-01-16T10:00:00Z",
  "end_date": "2027-01-16T12:00:00Z",
  "registration_deadline": "2027-01-15T18:00:00Z",
  "capacity": 60,
  "status": "upcoming"
}
```

**Allowed statuses:**
- `upcoming`
- `ongoing`
- `completed`
- `cancelled`

**Success Response (200):**

```json
{
  "success": true,
  "message": "Event updated successfully"
}
```

**Possible Errors:**

- `400` – Invalid event ID, request data or status.
- `404` – Event not found.

**Important implementation note:** If `status` is omitted, the current controller/model implementation defaults it to `upcoming`.

## 2.5 Delete Event

**Endpoint:** `DELETE /api/events/:id`

**Access:** Admin

**Description:** Deletes an event using its ID.

**Success Response (200):**

```json
{
  "success": true,
  "message": "Event deleted successfully"
}
```

**Possible Errors:**

- `400` – Invalid event ID.
- `404` – Event not found.

## 2.6 Register for an Event

**Endpoint:** `POST /api/events/:eventId/register`

**Access:** Authenticated user

**Description:** Registers the logged-in user for an event.

**Request Body:** No body required.

**Success Response (201):**

```json
{
  "success": true,
  "message": "Registered successfully",
  "data": {
    "id": 1
  }
}
```

**Registration Rules:**

- Event must exist.
- Event status must be `upcoming`.
- Event must not have started.
- Registration deadline must not have passed.
- User must not already have an active registration.
- Event capacity must not be exceeded.

**Possible Errors:**

- `400` – Invalid event ID.
- `400` – Registration is not available.
- `400` – Event has already started.
- `400` – Registration deadline has passed.
- `404` – Event not found.
- `409` – User already registered.
- `409` – Event is full.

## 2.7 View Event Registrations

**Endpoint:** `GET /api/events/:eventId/registrations`

**Access:** Admin

**Description:** Retrieves registrations for a particular event.

**Success Response (200):**

```json
{
  "success": true,
  "count": 1,
  "data": [
    {
      "id": 1,
      "event_id": 1,
      "user_id": 5,
      "registered_user_id": 5,
      "registration_status": "registered"
    }
  ]
}
```

The returned registration records include the database columns selected by the model.

**Possible Errors:**

- `400` – Invalid event ID.
- `404` – Event not found.

## 2.8 Cancel Event Registration

**Endpoint:** `PATCH /api/events/:eventId/cancel-registration`

**Access:** Authenticated user

**Description:** Cancels the logged-in user's active registration.

**Request Body:** No body required.

**Success Response (200):**

```json
{
  "success": true,
  "message": "Registration cancelled successfully"
}
```

**Possible Errors:**

- `400` – Invalid event ID.
- `404` – Event not found.
- `404` – Active registration not found.

---

# 3. Competitions APIs

## 3.1 Get All Competitions

**Endpoint:** `GET /api/competitions`

**Access:** Public

**Description:** Retrieves all competitions ordered by start date. Each competition also includes its associated event title when available.

**Success Response (200):**

```json
{
  "success": true,
  "count": 1,
  "data": [
    {
      "id": 1,
      "event_id": 1,
      "title": "Short Story Competition",
      "description": "Submit an original short story",
      "rules": "Follow the competition guidelines",
      "event_title": "Reading Club Meetup",
      "status": "upcoming"
    }
  ]
}
```

The actual records include the remaining competition database columns.

## 3.2 Get Competition by ID

**Endpoint:** `GET /api/competitions/:id`

**Access:** Public

**Description:** Retrieves a competition by ID.

**Success Response (200):**

```json
{
  "success": true,
  "data": {
    "id": 1,
    "title": "Short Story Competition",
    "event_title": "Reading Club Meetup",
    "status": "upcoming"
  }
}
```

**Possible Errors:**

- `400` – Invalid competition ID.
- `404` – Competition not found.

## 3.3 Create Competition

**Endpoint:** `POST /api/competitions`

**Access:** Admin

**Description:** Creates a competition.

**Request Body:**

```json
{
  "event_id": 1,
  "title": "Short Story Competition",
  "description": "Submit an original short story",
  "rules": "Follow the competition guidelines",
  "start_date": "2027-02-01T00:00:00Z",
  "end_date": "2027-02-15T23:59:00Z",
  "submission_deadline": "2027-02-10T23:59:00Z"
}
```

**Required fields:**
- `title`
- `start_date`
- `end_date`
- `submission_deadline`

**Optional fields:**
- `event_id`
- `description`
- `rules`

**Success Response (201):**

```json
{
  "success": true,
  "message": "Competition created successfully",
  "data": {
    "id": 1
  }
}
```

**Validation Rules:**

- Title is required.
- Dates must be valid.
- End date must be after start date.
- Submission deadline must fall between the start and end dates.
- Event ID must be a positive valid ID or null.
- Description and rules must be strings or null.

## 3.4 Update Competition

**Endpoint:** `PUT /api/competitions/:id`

**Access:** Admin

**Description:** Updates an existing competition.

**Request Body:**

```json
{
  "event_id": 1,
  "title": "Updated Short Story Competition",
  "description": "Updated description",
  "rules": "Updated competition rules",
  "start_date": "2027-02-02T00:00:00Z",
  "end_date": "2027-02-16T23:59:00Z",
  "submission_deadline": "2027-02-11T23:59:00Z",
  "status": "upcoming"
}
```

**Allowed statuses:**
- `upcoming`
- `ongoing`
- `judging`
- `completed`
- `cancelled`

**Success Response (200):**

```json
{
  "success": true,
  "message": "Competition updated successfully",
  "changed": true
}
```

`changed` is a boolean indicating whether the database reports an affected row.

**Possible Errors:**

- `400` – Invalid competition ID, dates, event ID or status.
- `404` – Competition not found.

## 3.5 Delete Competition

**Endpoint:** `DELETE /api/competitions/:id`

**Access:** Admin

**Description:** Deletes a competition.

**Success Response (200):**

```json
{
  "success": true,
  "message": "Competition deleted successfully"
}
```

**Possible Errors:**

- `400` – Invalid competition ID.
- `404` – Competition not found.

## 3.6 Submit Competition Entry

**Endpoint:** `POST /api/competitions/:competitionId/entries`

**Access:** Authenticated user

**Description:** Submits an entry to a competition for the logged-in user.

**Request Body:**

```json
{
  "title": "The Forgotten Library",
  "description": "An original short story",
  "submission_text": "Once upon a time...",
  "submission_url": null
}
```

**Required fields:**
- `title`
- At least one of `submission_text` or `submission_url`

**Optional fields:**
- `description`
- `submission_text`
- `submission_url`

**Success Response (201):**

```json
{
  "success": true,
  "message": "Entry submitted successfully",
  "data": {
    "id": 1
  }
}
```

**Validation Rules:**

- Entry title must be a non-empty string.
- Description must be a string or null.
- Submission text must be a string or null.
- Submission URL must be a string or null.
- At least one non-empty submission text or URL must be supplied.
- Submission URLs must use HTTP or HTTPS.
- Competition must exist and have `ongoing` status.
- Current time must be within the competition dates and before the submission deadline.

**Possible Errors:**

- `400` – Invalid competition ID.
- `400` – Missing entry title.
- `400` – Invalid submission data.
- `400` – Invalid URL.
- `400` – Submissions are currently closed.
- `404` – Competition not found.
- `409` – User has already submitted an entry.

## 3.7 View Competition Entries

**Endpoint:** `GET /api/competitions/:competitionId/entries`

**Access:** Admin

**Description:** Retrieves entries submitted to a competition.

**Success Response (200):**

```json
{
  "success": true,
  "count": 1,
  "data": [
    {
      "id": 1,
      "competition_id": 1,
      "user_id": 5,
      "title": "The Forgotten Library",
      "description": "An original short story",
      "submission_text": "Once upon a time...",
      "submission_url": null,
      "status": "submitted",
      "submitted_at": "2027-02-05T10:00:00.000Z"
    }
  ]
}
```

**Possible Errors:**

- `400` – Invalid competition ID.
- `404` – Competition not found.

## 3.8 Withdraw Competition Entry

**Endpoint:** `PATCH /api/competitions/:competitionId/withdraw`

**Access:** Authenticated user

**Description:** Withdraws the logged-in user's active submission.

**Request Body:** No body required.

**Success Response (200):**

```json
{
  "success": true,
  "message": "Entry withdrawn successfully"
}
```

**Possible Errors:**

- `400` – Invalid competition ID.
- `404` – No active entry found to withdraw.

## 3.9 Publish Competition Result

**Endpoint:** `POST /api/competitions/:competitionId/results`

**Access:** Admin

**Description:** Publishes a result for an eligible competition entry.

**Request Body:**

```json
{
  "entry_id": 1,
  "rank_position": 1,
  "score": 95.50,
  "remarks": "Excellent submission"
}
```

**Required fields:**
- `entry_id`
- `rank_position`

**Optional fields:**
- `score`
- `remarks`

**Success Response (201):**

```json
{
  "success": true,
  "message": "Competition result published successfully",
  "data": {
    "id": 1
  }
}
```

**Validation Rules:**

- Competition ID and entry ID must be valid positive IDs.
- Rank must be a positive integer.
- Score must be a non-negative number with up to two decimal places and cannot exceed 999999.99.
- Remarks must be a string or null.
- Competition must exist.
- Competition status must be `judging` or `completed`.
- Entry must belong to the competition and have `submitted` status.

**Possible Errors:**

- `400` – Invalid competition or entry ID.
- `400` – Invalid rank or score.
- `400` – Results cannot currently be published.
- `400` – Entry is not eligible for results.
- `404` – Competition not found.
- `409` – Entry or rank already has a result.

## 3.10 Get Competition Results

**Endpoint:** `GET /api/competitions/:competitionId/results`

**Access:** Public

**Description:** Retrieves published results ordered by rank position.

**Success Response (200):**

```json
{
  "success": true,
  "count": 1,
  "data": [
    {
      "id": 1,
      "competition_id": 1,
      "entry_id": 1,
      "rank_position": 1,
      "score": "95.50",
      "remarks": "Excellent submission",
      "entry_title": "The Forgotten Library"
    }
  ]
}
```

**Possible Errors:**

- `400` – Invalid competition ID.
- `404` – Competition not found.

---

# 4. General Error Handling

The APIs return JSON responses.

Common HTTP status codes:

| Status | Meaning |
|---|---|
| 200 | Request successful |
| 201 | Resource created successfully |
| 400 | Invalid input or request |
| 401 | Authentication required |
| 403 | Access denied |
| 404 | Resource not found |
| 409 | Duplicate or conflicting operation |
| 500 | Internal server error |

Authentication and role errors are handled by the shared authentication and authorization middleware.

Unexpected server errors are passed to the common error middleware.

---

# 5. Database Tables Used

## Events
- `events`
- `event_registrations`

## Competitions
- `competitions`
- `competition_entries`
- `competition_results`

User-related foreign keys reference the shared `users` table.

---

# 6. Important Implementation Notes

1. Event and competition listing endpoints currently return all matching records without pagination.
2. Event registration is limited by event status, start date, registration deadline and capacity.
3. A user can have only one competition entry per competition under the current database uniqueness constraint. Withdrawing an entry does not remove that record, so the user cannot submit another entry for the same competition under the current implementation.
4. Competition results can only be published for submitted entries.
5. Deleting an event or competition may affect associated records according to the configured foreign-key deletion rules.
6. The API paths must be confirmed after the routers are integrated into the shared `server.js`.

---

**Documentation status:** Prepared from the Events and Competitions route, controller and model implementations. Example responses are illustrative; verify exact returned database fields and runtime responses during API testing.