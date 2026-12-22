"use strict";

const bookModel = require("../models/bookModel");

const {
    validateId,
    validateBook,
    validateFilters
} = require("../validators/bookValidator");

function handleError(error, res, next) {
    if (error.code === "ADMIN_FORBIDDEN") {
        return res.status(403).json({
            success: false,
            message: "Administrator access required."
        });
    }

    if (error.code === "INVALID_BOOK_INPUT") {
        return res.status(400).json({
            success: false,
            message: "Invalid book input."
        });
    }

    if (error.code === "ER_DUP_ENTRY") {
        return res.status(409).json({
            success: false,
            message: "Book ISBN already exists."
        });
    }

    if (error.code === "ER_NO_REFERENCED_ROW_2") {
        return res.status(400).json({
            success: false,
            message: "Invalid book category."
        });
    }

    next(error);
}

function rejectQuery(req) {
    if (Object.keys(req.query).length > 0) {
        const error = new Error("Unexpected query.");
        error.code = "INVALID_BOOK_INPUT";
        throw error;
    }
}

async function listBooks(req, res, next, searchRequired) {
    try {
        const filters = validateFilters(
            req.query,
            searchRequired
        );

        const rows = await bookModel.getAllBooks(filters);
        const books = rows.slice(0, 20);

        return res.status(200).json({
            success: true,
            count: books.length,
            data: books,
            pagination: {
                page: filters.page,
                pageSize: 20,
                hasNextPage: rows.length > 20
            }
        });
    } catch (error) {
        handleError(error, res, next);
    }
}

function getAllBooks(req, res, next) {
    return listBooks(req, res, next, false);
}

function searchBooks(req, res, next) {
    return listBooks(req, res, next, true);
}

async function getBookById(req, res, next) {
    try {
        rejectQuery(req);

        const id = validateId(req.params.id);
        const book = await bookModel.getBookById(id);

        if (!book) {
            return res.status(404).json({
                success: false,
                message: "Book not found."
            });
        }

        return res.status(200).json({
            success: true,
            data: book
        });
    } catch (error) {
        handleError(error, res, next);
    }
}

async function createBook(req, res, next) {
    try {
        rejectQuery(req);

        const input = validateBook(req.body);
        const id = await bookModel.createBook(String(req.user.id), input);

        return res.status(201).json({
            success: true,
            message: "Book added successfully.",
            data: { id: String(id) }
        });
    } catch (error) {
        handleError(error, res, next);
    }
}

async function updateBook(req, res, next) {
    try {
        rejectQuery(req);

        const id = validateId(req.params.id);
        const input = validateBook(req.body);

        const affected = await bookModel.updateBook(
            String(req.user.id), id,
            input
        );

        if (!affected) {
            return res.status(404).json({
                success: false,
                message: "Active book not found."
            });
        }

        return res.status(200).json({
            success: true,
            message: "Book updated successfully."
        });
    } catch (error) {
        handleError(error, res, next);
    }
}

async function deactivateBook(req, res, next) {
    try {
        rejectQuery(req);

        if (req.body !== undefined &&
            (!req.body ||
             typeof req.body !== "object" ||
             Array.isArray(req.body) ||
             Object.keys(req.body).length > 0)) {
            const error = new Error("Unexpected body.");
            error.code = "INVALID_BOOK_INPUT";
            throw error;
        }

        const id = validateId(req.params.id);
        const affected = await bookModel.deactivateBook(String(req.user.id), id);

        if (!affected) {
            return res.status(404).json({
                success: false,
                message: "Active book not found."
            });
        }

        return res.status(200).json({
            success: true,
            message: "Book deactivated successfully."
        });
    } catch (error) {
        handleError(error, res, next);
    }
}

module.exports = {
    getAllBooks,
    searchBooks,
    getBookById,
    createBook,
    updateBook,
    deactivateBook
};
