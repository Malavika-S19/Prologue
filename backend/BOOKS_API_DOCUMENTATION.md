
# Books API Documentation

## Base URL

`http://localhost:3000/api/books`

## Authentication

- Viewing books and searching are public operations.
- Creating, updating, and deactivating books require administrator authentication.
- Admin authentication and role middleware are pending integration with the shared backend.

---

## 1. Get All Books

**GET** `/api/books`

Retrieves active books. Supports optional search, category filtering, and sorting.

### Query Parameters

| Parameter | Description |
|---|---|
| `q` | Search by title, author, or ISBN |
| `categoryId` | Filter by category ID |
| `sortBy` | Sort order: `newest`, `oldest`, `title_asc`, `title_desc`, `author_asc` |

### Example

`GET /api/books?q=harry&sortBy=title_asc`

### Success Response

**200 OK**

```json
{
  "success": true,
  "data": [
    {
      "id": 1,
      "title": "Harry Potter",
      "author": "J.K. Rowling",
      "category_name": "Fantasy"
    }
  ]
}
```

---

## 2. Get Book by ID

**GET** `/api/books/:id`

Retrieves details of a specific active book.

### Example

`GET /api/books/1`

### Success Response

**200 OK**

```json
{
  "success": true,
  "data": {
    "id": 1,
    "title": "Harry Potter",
    "author": "J.K. Rowling"
  }
}
```

### Error Response

**404 Not Found**

```json
{
  "success": false,
  "message": "Book not found"
}
```

---

## 3. Search Books

**GET** `/api/books/search?q=keyword`

Searches for books using their title, author, or ISBN.

### Example

`GET /api/books/search?q=harry`

### Success Response

**200 OK**

```json
{
  "success": true,
  "data": []
}
```

### Error Response

**400 Bad Request**

```json
{
  "success": false,
  "message": "Search query is required"
}
```

---

## 4. Create a Book

**POST** `/api/books`

Creates a new book.

**Authentication:** Administrator only (middleware integration pending).

### Request Body

```json
{
  "title": "The Hobbit",
  "author": "J.R.R. Tolkien",
  "category_id": 1,
  "isbn": "9780547928227",
  "description": "A fantasy adventure novel.",
  "publisher": "George Allen & Unwin",
  "publication_date": "1937-09-21",
  "cover_image_url": "https://example.com/cover.jpg",
  "page_count": 310
}
```

**Required fields:** `title`, `author`

Other fields are optional.

### Success Response

**201 Created**

```json
{
  "success": true,
  "message": "Book created successfully",
  "data": {
    "id": 2
  }
}
```

---

## 5. Update a Book

**PUT** `/api/books/:id`

Updates a book's details.

**Authentication:** Administrator only (middleware integration pending).

### Request Body

```json
{
  "title": "The Hobbit - Updated Edition",
  "author": "J.R.R. Tolkien",
  "category_id": 1,
  "isbn": "9780547928227",
  "description": "Updated book description.",
  "publisher": "HarperCollins",
  "publication_date": "1937-09-21",
  "cover_image_url": "https://example.com/updated-cover.jpg",
  "page_count": 320
}
```

**Required fields:** `title`, `author`

This endpoint performs a full update. Optional fields not supplied are stored as `NULL`.

### Success Response

**200 OK**

```json
{
  "success": true,
  "message": "Book updated successfully"
}
```

---

## 6. Deactivate a Book

**PATCH** `/api/books/:id/deactivate`

Deactivates a book without permanently deleting its database record.

**Authentication:** Administrator only (middleware integration pending).

### Success Response

**200 OK**

```json
{
  "success": true,
  "message": "Book deactivated successfully"
}
```

---

## Current Implementation Status

| Feature | Status |
|---|---|
| Get all books | Implemented |
| Search and filter books | Implemented |
| Sort books | Implemented |
| Get book by ID | Implemented |
| Create a book | Controller and model implemented |
| Update a book | Controller and model implemented |
| Deactivate a book | Controller and model implemented |
| Admin authentication | Pending shared middleware integration |
| Genre and mood filters | Pending |
| Book recommendations | Pending |
| Pagination | Pending |
| Genre and mood listing endpoints | Pending |

## Notes

- All database operations use the shared MySQL connection pool.
- The Books module uses the existing `books` and `categories` tables.
- User authentication and role authorization will use the shared backend middleware.
- The Books routes must be mounted by the integration owner in `server.js`.
- API responses and error handling should be verified through testing after middleware integration.
