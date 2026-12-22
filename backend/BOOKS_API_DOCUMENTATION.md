# Prologue Books API

Base URL: /api/books

## Public endpoints

| Method | Endpoint | Purpose |
|---|---|---|
| GET | /api/books | List active books |
| GET | /api/books/search?q=keyword | Search active books |
| GET | /api/books/:id | View active book details |

## Catalogue filters

- q: Search title, author and ISBN.
- categoryId: Filter by category identifier.
- sortBy: newest, oldest, title_asc, title_desc, author_asc.
- page: Integer from 1 to 9999.
- Page size: 20 books.
- Search treats SQL wildcard characters literally.

List and search responses contain success, count, data
and pagination.

Pagination contains page, pageSize and hasNextPage.

## Administrator endpoints

| Method | Endpoint | Purpose |
|---|---|---|
| POST | /api/books | Create a book |
| PUT | /api/books/:id | Replace book details |
| PATCH | /api/books/:id/deactivate | Deactivate a book |

Administrator endpoints require an authenticated,
active, verified administrator account.

Authorization is checked in both middleware and
the database write transaction.

State-changing requests require the configured
frontend Origin and authentication cookie.

## Book fields

Required:

- title: Maximum 255 characters.
- author: Maximum 255 characters.

Optional:

- category_id: Existing category identifier.
- isbn: Maximum 20 characters, unique.
- description: Maximum 10000 characters.
- publisher: Maximum 255 characters.
- publication_date: YYYY-MM-DD.
- cover_image_url: HTTPS URL, maximum 2048 characters.
- page_count: Positive integer up to 4294967295.

PUT replaces the book details. Omitted optional
fields become null.

Use strings for large database identifiers.

Deactivation hides books from public catalogue,
search and detail endpoints without deleting records.

## HTTP status codes

- 200: Successful request.
- 201: Book created.
- 400: Invalid input or category.
- 401: Authentication required.
- 403: Forbidden request.
- 404: Active book not found.
- 409: Duplicate ISBN.
- 429: Rate limit exceeded.

## Database

Migration: database/books_reading.sql

Apply the migration to the selected database before
starting the updated backend.

The migration creates 14 Books and Reading tables.

## Administrator dashboard

GET /api/admin/dashboard

The books object contains:

- total
- active
- inactive
- categories
- genres
- moods

## Security

- Parameterized SQL.
- Strict request validation.
- Administrator transaction authorization.
- CSRF protection.
- Request rate limiting.
- Cache-Control: no-store.
- Soft deactivation.

## Testing

- 60 Books validator tests.
- 22 isolated Books integration tests.
- 3 direct model authorization checks.
- Development API smoke test.

## Pending team implementation

Genre and mood filtering, recommendations, reading
management, reviews, goals and achievements remain
part of the assigned team development work.

The presence of database tables does not mean that
their corresponding APIs are complete.
