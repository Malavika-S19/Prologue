"use strict";

const STORY_TYPES = Object.freeze([
    "normal",
    "interactive"
]);

const GENRES = Object.freeze([
    "fantasy",
    "mystery",
    "romance",
    "horror",
    "adventure",
    "comedy",
    "thriller",
    "science_fiction"
]);

const MOODS = Object.freeze([
    "emotional",
    "happy",
    "inspiring",
    "peaceful",
    "mysterious"
]);

const LANGUAGES = Object.freeze({
    en: "English",
    ml: "Malayalam",
    hi: "Hindi",
    ta: "Tamil",
    te: "Telugu",
    kn: "Kannada",
    fr: "French",
    es: "Spanish"
});

const LENGTH_RULES = Object.freeze({
    short: Object.freeze({
        minWords: 300,
        maxWords: 500,
        maxChapters: 3
    }),
    medium: Object.freeze({
        minWords: 600,
        maxWords: 1000,
        maxChapters: 6
    }),
    long: Object.freeze({
        minWords: 1200,
        maxWords: 2000,
        maxChapters: 10
    })
});

const INTERACTIVE_RULES = Object.freeze({
    minChapterWords: 200,
    maxChapterWords: 400,
    choicesPerChapter: 3
});

const INPUT_LIMITS = Object.freeze({
    title: 200,
    customPrompt: 2000
});

module.exports = {
    STORY_TYPES,
    GENRES,
    MOODS,
    LANGUAGES,
    LENGTH_RULES,
    INTERACTIVE_RULES,
    INPUT_LIMITS
};
