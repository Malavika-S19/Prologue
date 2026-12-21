(function () {
  "use strict";

  const selector = document.getElementById("bookSelector");
  const addButton = document.getElementById("addBookButton");
  const filter = document.getElementById("statusFilter");
  const grid = document.getElementById("readingGrid");
  const emptyMessage = document.getElementById("emptyReading");

  if (!selector || !addButton || !filter || !grid) return;

  const books = window.PROLOGUE_BOOKS || [];
  const STORAGE_KEY = "prologueReadingList";

  let readingList = [];

  try {
    readingList = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
    if (!Array.isArray(readingList)) readingList = [];
  } catch (error) {
    readingList = [];
  }

  const statuses = {
    want: "Want to Read",
    reading: "Currently Reading",
    completed: "Completed"
  };

  books.forEach(function (book) {
    const option = document.createElement("option");
    option.value = book.id;
    option.textContent = book.title + " — " + book.author;
    selector.appendChild(option);
  });

  function saveList() {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(readingList));
  }

  function renderList() {
    grid.innerHTML = "";

    const selectedStatus = filter.value;

    const visibleBooks = readingList.filter(function (item) {
      return selectedStatus === "all" || item.status === selectedStatus;
    });

    emptyMessage.style.display = visibleBooks.length ? "none" : "block";

    visibleBooks.forEach(function (item) {
      const book = books.find(function (book) {
        return book.id === item.id;
      });

      if (!book) return;

      const card = document.createElement("article");
      card.className = "reading-card";

      if (book.cover) {
        const cover = document.createElement("img");
        cover.className = "reading-cover";
        cover.src = book.cover;
        cover.alt = "Cover of " + book.title;
        cover.loading = "lazy";

        cover.onerror = function () {
          cover.style.display = "none";
        };

        card.appendChild(cover);
      }

      const details = document.createElement("div");
      details.className = "reading-details";

      const title = document.createElement("h3");
      title.textContent = book.title;

      const author = document.createElement("p");
      author.textContent = "By " + book.author;

      const statusText = document.createElement("p");
      statusText.className = "reading-status";
      statusText.textContent = statuses[item.status] || statuses.want;

      const statusSelect = document.createElement("select");
      statusSelect.setAttribute("aria-label", "Reading status for " + book.title);

      Object.keys(statuses).forEach(function (key) {
        const option = document.createElement("option");
        option.value = key;
        option.textContent = statuses[key];
        option.selected = item.status === key;
        statusSelect.appendChild(option);
      });

      statusSelect.addEventListener("change", function () {
        item.status = statusSelect.value;
        saveList();
        renderList();
      });

      const removeButton = document.createElement("button");
      removeButton.type = "button";
      removeButton.className = "remove-book";
      removeButton.textContent = "Remove";

      removeButton.addEventListener("click", function () {
        readingList = readingList.filter(function (entry) {
          return entry.id !== item.id;
        });

        saveList();
        renderList();
      });

      details.appendChild(title);
      details.appendChild(author);
      details.appendChild(statusText);
      details.appendChild(statusSelect);
      details.appendChild(removeButton);

      card.appendChild(details);
      grid.appendChild(card);
    });
  }

  addButton.addEventListener("click", function () {
    const bookId = selector.value;

    if (!bookId) {
      alert("Please choose a book first.");
      return;
    }

    const alreadyAdded = readingList.some(function (item) {
      return item.id === bookId;
    });

    if (alreadyAdded) {
      alert("This book is already in your reading list.");
      return;
    }

    readingList.push({
      id: bookId,
      status: "want"
    });

    saveList();
    selector.value = "";
    renderList();
  });

  filter.addEventListener("change", renderList);

  renderList();
})();