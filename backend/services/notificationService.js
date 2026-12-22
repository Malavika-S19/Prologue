const {
    createNotification
} = require("../models/notificationModel");

async function notifyUser(input) {
    return createNotification(input);
}

module.exports = {
    notifyUser
};
