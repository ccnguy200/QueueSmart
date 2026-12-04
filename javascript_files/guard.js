// Login check for every user page and admin page (loaded first, in the <head>)
// Not logged in: go to the login page.
// Logged in, but this page is for the other kind of account: go to your own dashboard.
// The kind of account (user or admin) comes from the database, so changing the page cannot fake it.

// The admin pages (every other page that loads this file is a user page)
const ADMIN_PAGES = ["admin_dashboard.html", "service_management.html", "queue_management.html", "admin_calendar.html", "now_serving_admin.html", "admin_reports.html"];

// true if this page is one of the admin pages
function isAdminPage() {
    for (let i = 0; i < ADMIN_PAGES.length; i++) {
        if (window.location.pathname.indexOf(ADMIN_PAGES[i]) !== -1) {
            return true;
        }
    }
    return false;
}

// Check who is logged in and send them to the right place
async function checkLogin() {
    const userName = sessionStorage.getItem("userName");
    if (userName === null) {
        window.location.replace("../home_page/login.html");
        return;
    }

    try {
        const response = await fetch("/api/auth/profile?email=" + encodeURIComponent(userName));

        // The account is gone (for example after npm run reset-db): log in again
        if (response.status === 404) {
            sessionStorage.removeItem("userName");
            window.location.replace("../home_page/login.html");
            return;
        }

        const data = await response.json();
        if (!response.ok || !data.success) {
            return;
        }

        if (isAdminPage() && data.role !== "admin") {
            window.location.replace("../user_page/user_dashboard.html");
        } else if (!isAdminPage() && data.role === "admin") {
            window.location.replace("../admin_page/admin_dashboard.html");
        } else if (isAdminPage()) {
            // The server keeps the admin's login session (it ends when the server restarts or after 8 hours):
            // without it the admin pages cannot load anything, so log in again
            const adminCheck = await fetch("/api/admin/queue");
            if (adminCheck.status === 403) {
                sessionStorage.removeItem("userName");
                window.location.replace("../home_page/login.html");
            }
        }
    } catch (err) {
        console.log("Could not check the login.");
    }
}

checkLogin();

// After Logout, the Back button can show an old page from the browser's memory: check again
window.addEventListener("pageshow", function (event) {
    if (event.persisted) {
        checkLogin();
    }
});
