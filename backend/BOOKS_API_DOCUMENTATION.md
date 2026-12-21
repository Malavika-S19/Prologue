
# Books API Documentation

Base URL: /api/books

## 1. Get All Books

- Method: GET
- Endpoint: /api/books
- Authentication: Not required

Description: Retrieves all active books.

## 2. Get Book by ID

- Method: GET
- Endpoint: /api/books/:id
- Authentication: Not required

Description: Retrieves a particular book using its ID.

## 3. Search Books

- Method: GET
- Endpoint: /api/books/search?q=keyword
- Authentication: Not required

Description: Searches books by title, author, or ISBN.

## 4. Add a Book

- Method: POST
- Endpoint: /api/books
- Authentication: Admin only (pending middleware integration)

Request Body:
{
  "title": "Example Book",
  "author": "Example Author",
  "category_id": 1,
  "isbn": "1234567890",
  "description": "Book description",
  "publisher": "Example Publisher",
  "page_count": 200
}

## 5. Update a Book

- Method: PUT
- Endpoint: /api/books/:id
- Authentication: Admin only (pending middleware integration)

Description: Updates existing book details.

## 6. Deactivate a Book

- Method: PATCH
- Endpoint: /api/books/:id/deactivate
- Authentication: Admin only (pending middleware integration)

Description: Deactivates a book without permanently deleting it.
