// Card checks shared by admin registration (routes/auth.js) and joining a queue (routes/userQueue.js)
// so both use the same rules and messages

// Returns true if the text only has the numbers 0-9
function isAllDigits(text) {
    for (let i = 0; i < text.length; i++) {
        if (text[i] < "0" || text[i] > "9") {
            return false;
        }
    }
    return true;
}

// Check a card number (16 digits), an expiry date (MM/YY, not expired) and a CVV (3 digits)
// Returns an error message, or "" if the card is fine
function checkCard(cardNumber, cardExpiry, cardCVV) {
    const number = String(cardNumber || "").trim();
    const expiry = String(cardExpiry || "").trim();
    const cvv = String(cardCVV || "").trim();

    // Card number must be 16 digits
    if (number.length !== 16 || !isAllDigits(number)) {
        return "Card Number must be 16 digits (numbers only)!";
    }

    // Expiry must look like MM/YY
    const month = expiry.substring(0, 2);
    const year = expiry.substring(3, 5);
    if (expiry.length !== 5 || expiry[2] !== "/" || !isAllDigits(month) || !isAllDigits(year)) {
        return "Expiry must be in MM/YY format!";
    }

    // Month must be between 01 and 12
    if (Number(month) < 1 || Number(month) > 12) {
        return "Expiry month must be between 01 and 12!";
    }

    // Card cannot be expired
    const now = new Date();
    const thisMonth = now.getMonth() + 1;
    const thisYear = now.getFullYear() - 2000;
    if (Number(year) < thisYear || (Number(year) === thisYear && Number(month) < thisMonth)) {
        return "This card has expired!";
    }

    // CVV must be 3 digits
    if (cvv.length !== 3 || !isAllDigits(cvv)) {
        return "CVV must be 3 digits!";
    }

    return "";
}

module.exports = {
    isAllDigits: isAllDigits,
    checkCard: checkCard
};
