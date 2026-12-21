"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const {
    validateStoryResponse
} = require("../services/ai/storyResponseValidator");

const {
    validateStoryInput
} = require("../services/ai/storyInputValidator");

const preferences = validateStoryInput({
    storyType: "normal",
    genre: "fantasy",
    mood: "happy",
    length: "short",
    language: "en"
});

const interactivePreferences = validateStoryInput({
    storyType: "interactive",
    genre: "mystery",
    mood: "mysterious",
    length: "short",
    language: "en"
});

const validStory = {
    title: "The Hidden Library",
    description: "A magical library adventure.",
    chapterTitle: "The Secret Door",
    content: "A reader discovers a magical library.",
    contextSummary: "The reader discovers a secret library.",
    language: "en",
    length: "short",
    choices: []
};

const interactiveStory = {
    ...validStory,
    choices: [
        "Open the secret door",
        "Read the magical book",
        "Explore the staircase"
    ]
};

function validate(story, expected = preferences) {
    return validateStoryResponse(
        JSON.stringify(story),
        expected
    );
}

test("accepts valid normal story", () => {
    const result = validate(validStory);
    assert.deepEqual(result, validStory);
});

test("accepts valid interactive story", () => {
    const result = validate(
        interactiveStory,
        interactivePreferences
    );

    assert.equal(result.choices.length, 3);
});

test("accepts JSON with surrounding whitespace", () => {
    const result = validateStoryResponse(
        " \n" + JSON.stringify(validStory) + "\n ",
        preferences
    );

    assert.equal(result.title, validStory.title);
});

test("preserves reader supplied title", () => {
    const expected = {
        ...preferences,
        title: "My Own Title"
    };

    assert.equal(
        validate(validStory, expected).title,
        "My Own Title"
    );
});

test("uses generated title when reader omits title", () => {
    assert.equal(
        validate(validStory).title,
        validStory.title
    );
});

test("trims generated text", () => {
    const result = validate({
        ...validStory,
        title: "  The Hidden Library  "
    });

    assert.equal(result.title, "The Hidden Library");
});

test("returns immutable validated story", () => {
    const result = validate(
        interactiveStory,
        interactivePreferences
    );

    assert.ok(Object.isFrozen(result));
    assert.ok(Object.isFrozen(result.choices));
});

test("accepts matching Malayalam language code", () => {
    const result = validate(
        {
            ...validStory,
            language: "ml"
        },
        {
            ...preferences,
            language: "ml"
        }
    );

    assert.equal(result.language, "ml");
});

const invalidRawCases = [
    [null, "INVALID_RESPONSE_SIZE"],
    [123, "INVALID_RESPONSE_SIZE"],
    [{}, "INVALID_RESPONSE_SIZE"],
    ["", "INVALID_RESPONSE_SIZE"],
    ["   ", "INVALID_RESPONSE_SIZE"],
    ["a".repeat(50001), "INVALID_RESPONSE_SIZE"],
    ["not json", "INVALID_STORY_JSON"],
    ["{", "INVALID_STORY_JSON"],
    ["```json\n{}\n```", "INVALID_STORY_JSON"],
    ["{}{}", "INVALID_STORY_JSON"],
    ["null", "INVALID_STORY_OBJECT"],
    ["[]", "INVALID_STORY_OBJECT"],
    ["123", "INVALID_STORY_OBJECT"],
    ['"story"', "INVALID_STORY_OBJECT"]
];

invalidRawCases.forEach(([raw, code], index) => {
    test(`rejects raw response ${index + 1}: ${code}`, () => {
        assert.throws(
            () => validateStoryResponse(raw, preferences),
            {code}
        );
    });
});

for (const field of Object.keys(validStory)) {
    test(`rejects missing ${field}`, () => {
        const story = {...validStory};
        delete story[field];

        assert.throws(
            () => validate(story),
            {code: "MISSING_STORY_FIELD"}
        );
    });
}

const invalidFields = [
    ["title", "", "INVALID_GENERATED_TITLE"],
    ["title", 123, "INVALID_GENERATED_TITLE"],
    ["title", "a".repeat(201), "INVALID_GENERATED_TITLE"],
    ["description", "", "INVALID_STORY_DESCRIPTION"],
    ["description", {}, "INVALID_STORY_DESCRIPTION"],
    ["description", "a".repeat(5001), "INVALID_STORY_DESCRIPTION"],
    ["chapterTitle", "", "INVALID_CHAPTER_TITLE"],
    ["chapterTitle", "a".repeat(201), "INVALID_CHAPTER_TITLE"],
    ["content", "", "INVALID_STORY_CONTENT"],
    ["content", "   ", "INVALID_STORY_CONTENT"],
    ["content", [], "INVALID_STORY_CONTENT"],
    ["content", "abc\u0000def", "INVALID_STORY_CONTENT"],
    ["contextSummary", "", "INVALID_CONTEXT_SUMMARY"],
    ["contextSummary", "a".repeat(5001), "INVALID_CONTEXT_SUMMARY"],
    ["language", "ml", "STORY_LANGUAGE_MISMATCH"],
    ["language", "EN", "STORY_LANGUAGE_MISMATCH"],
    ["length", "long", "STORY_LENGTH_MISMATCH"],
    ["choices", null, "INVALID_STORY_CHOICES"],
    ["choices", ["Continue"], "INVALID_STORY_CHOICES"]
];

invalidFields.forEach(([field, value, code], index) => {
    test(`rejects invalid field ${index + 1}: ${field}`, () => {
        assert.throws(
            () => validate({
                ...validStory,
                [field]: value
            }),
            {code}
        );
    });
});

for (const field of [
    "userId",
    "creditCost",
    "role",
    "visibility",
    "status",
    "storyId"
]) {
    test(`rejects unexpected field ${field}`, () => {
        assert.throws(
            () => validate({
                ...validStory,
                [field]: "unexpected"
            }),
            {code: "UNEXPECTED_RESPONSE_FIELD"}
        );
    });
}

test("rejects prototype-related JSON fields", () => {
    const raw = JSON.stringify(validStory)
        .slice(0, -1) +
        ',"__proto__":{"admin":true}}';

    assert.throws(
        () => validateStoryResponse(raw, preferences),
        {code: "UNEXPECTED_RESPONSE_FIELD"}
    );
});

const invalidChoices = [
    [[], "INVALID_STORY_CHOICES"],
    [["A"], "INVALID_STORY_CHOICES"],
    [["A", "B"], "INVALID_STORY_CHOICES"],
    [["A", "B", "C", "D"], "INVALID_STORY_CHOICES"],
    [["A", "", "C"], "INVALID_CHOICE_TEXT"],
    [["A", 123, "C"], "INVALID_CHOICE_TEXT"],
    [["A", {}, "C"], "INVALID_CHOICE_TEXT"],
    [["A", "a".repeat(1001), "C"], "INVALID_CHOICE_TEXT"],
    [["Open door", "Open door", "Leave"], "DUPLICATE_STORY_CHOICES"],
    [["Open door", "OPEN DOOR", "Leave"], "DUPLICATE_STORY_CHOICES"],
    [["Open door", " Open door ", "Leave"], "DUPLICATE_STORY_CHOICES"],
    [["Open door", "Open  door", "Leave"], "DUPLICATE_STORY_CHOICES"]
];

invalidChoices.forEach(([choices, code], index) => {
    test(`rejects interactive choices ${index + 1}`, () => {
        assert.throws(
            () => validate(
                {
                    ...interactiveStory,
                    choices
                },
                interactivePreferences
            ),
            {code}
        );
    });
});

test("rejects missing expected preferences", () => {
    assert.throws(
        () => validateStoryResponse(
            JSON.stringify(validStory),
            null
        ),
        {code: "INVALID_EXPECTED_PREFERENCES"}
    );
});

test("rejects unresolved Surprise Me preferences", () => {
    assert.throws(
        () => validate(
            validStory,
            {surpriseMe: true}
        ),
        {code: "INVALID_EXPECTED_PREFERENCES"}
    );
});

test("rejects mismatched expected operation", () => {
    assert.throws(
        () => validate(validStory, {
            ...preferences,
            operation: "normal_long"
        }),
        {code: "INVALID_EXPECTED_OPERATION"}
    );
});

test("accepts resolved Surprise Me preferences", () => {
    const expected = validateStoryInput({
        surpriseMe: true,
        length: "short",
        language: "en"
    });

    assert.deepEqual(
        validate(validStory, expected),
        validStory
    );
});

test("rejects invalid generated title even with reader title", () => {
    assert.throws(
        () => validate(
            {...validStory, title: null},
            {...preferences, title: "Reader Title"}
        ),
        {code: "INVALID_GENERATED_TITLE"}
    );
});
