// This file manages the workshop section, allowing users to create, share, and browse user-generated content related to games.

document.addEventListener('DOMContentLoaded', () => {
    const workshopContainer = document.getElementById('workshop-container');
    const createContentForm = document.getElementById('create-content-form');
    const contentList = document.getElementById('content-list');

    let userGeneratedContent = [];

    createContentForm.addEventListener('submit', (e) => {
        e.preventDefault();
        const title = document.getElementById('content-title').value;
        const description = document.getElementById('content-description').value;

        if (title && description) {
            const newContent = {
                title: title,
                description: description,
                id: Date.now()
            };
            userGeneratedContent.push(newContent);
            displayContent();
            createContentForm.reset();
        }
    });

    function displayContent() {
        contentList.innerHTML = '';
        userGeneratedContent.forEach(content => {
            const contentItem = document.createElement('div');
            contentItem.classList.add('content-item');
            contentItem.innerHTML = `
                <h3>${content.title}</h3>
                <p>${content.description}</p>
            `;
            contentList.appendChild(contentItem);
        });
    }
});