
const API_URL = "http://127.0.0.1:8000";

let token = localStorage.getItem("nexcampus_token");
let currentRole = localStorage.getItem("nexcampus_role");

function showPortal(role) {
    document.querySelectorAll(".portal").forEach(p => p.classList.add("hidden"));
    document.getElementById(role + "Portal").classList.remove("hidden");
    document.getElementById("authMessage").textContent = "";
}

function showMessage(message, success = false) {
    const element = document.getElementById("authMessage");
    element.textContent = message;
    element.style.color = success ? "green" : "red";
}

async function api(path, options = {}) {
    const headers = {
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(options.headers || {})
    };

    const response = await fetch(API_URL + path, {
        ...options,
        headers
    });

    const data = await response.json().catch(() => ({}));

    if (!response.ok) {
        throw new Error(data.detail || "Something went wrong.");
    }

    return data;
}

async function login(role, email, password) {
    const endpoints = {
        student: "/auth/student/login",
        admin: "/auth/admin/login",
        canteen: "/auth/canteen/login"
    };

    try {
        const data = await api(endpoints[role], {
            method: "POST",
            body: JSON.stringify({ email, password })
        });

        token = data.access_token;
        currentRole = role;

        localStorage.setItem("nexcampus_token", token);
        localStorage.setItem("nexcampus_role", role);

        await loadDashboard();
        showMessage("Login successful!", true);
    } catch (error) {
        showMessage(error.message);
    }
}

document.getElementById("studentLoginForm").addEventListener("submit", e => {
    e.preventDefault();
    login(
        "student",
        document.getElementById("studentEmail").value,
        document.getElementById("studentPassword").value
    );
});

document.getElementById("adminLoginForm").addEventListener("submit", e => {
    e.preventDefault();
    login(
        "admin",
        document.getElementById("adminEmail").value,
        document.getElementById("adminPassword").value
    );
});

document.getElementById("canteenLoginForm").addEventListener("submit", e => {
    e.preventDefault();
    login(
        "canteen",
        document.getElementById("canteenEmail").value,
        document.getElementById("canteenPassword").value
    );
});

// Student registration
document.getElementById("registerForm").addEventListener("submit", async e => {
    e.preventDefault();

    try {
        await api("/auth/register", {
            method: "POST",
            body: JSON.stringify({
                name: document.getElementById("regName").value,
                email: document.getElementById("regEmail").value,
                password: document.getElementById("regPassword").value,
                department: document.getElementById("regDepartment").value
            })
        });

        showMessage("Registration successful! You can now log in.", true);
        e.target.reset();
    } catch (error) {
        showMessage(error.message);
    }
});

async function loadDashboard() {
    document.getElementById("authSection").classList.add("hidden");
    document.getElementById("dashboard").classList.remove("hidden");

    document.getElementById("studentDashboard").classList.add("hidden");
    document.getElementById("adminDashboard").classList.add("hidden");
    document.getElementById("canteenDashboard").classList.add("hidden");

    updateDashboardNavigation(currentRole);

    const profile = await api("/students/me");
    document.getElementById("welcomeMessage").textContent =
        "Welcome, " + (profile.name || "User") + "!";

    if (currentRole === "student") {
        document.getElementById("dashboardTitle").textContent = "Student Dashboard";
        document.getElementById("studentDashboard").classList.remove("hidden");
        await loadAnnouncements();
        await loadMyComplaints();
        await loadStudentMenu();
    }

    if (currentRole === "admin") {
        document.getElementById("dashboardTitle").textContent = "Admin Dashboard";
        document.getElementById("adminDashboard").classList.remove("hidden");
        await loadAdminComplaints();
        await loadStaff();
    }

    if (currentRole === "canteen") {
        document.getElementById("dashboardTitle").textContent = "Canteen Staff Dashboard";
        document.getElementById("canteenDashboard").classList.remove("hidden");
        await loadAllStaffComplaints();
        await loadAssignedComplaints();
        await loadMenu("staffMenu", true);
        await loadOverallFeedback();
    }
}

async function loadAnnouncements() {
    const items = await api("/announcements");
    const container = document.getElementById("announcements");
    container.innerHTML = "";

    items.forEach(item => {
        const card = document.createElement("div");
        card.className = "portal";
        const title = document.createElement("h4");
        const content = document.createElement("p");
        title.textContent = item.title;
        content.textContent = item.content;
        card.append(title, content);
        container.appendChild(card);
    });
}

document.getElementById("complaintForm").addEventListener("submit", async e => {
    e.preventDefault();

    try {
        await api("/canteen/issues", {
            method: "POST",
            body: JSON.stringify({
                title: document.getElementById("complaintTitle").value,
                description: document.getElementById("complaintDescription").value
            })
        });

        alert("Complaint submitted successfully!");
        e.target.reset();
        await loadMyComplaints();
    } catch (error) {
        alert(error.message);
    }
});

async function loadMyComplaints() {
    const items = await api("/canteen/issues/my");
    const container = document.getElementById("myComplaints");
    container.innerHTML = "";

    items.forEach(item => {
        const card = document.createElement("div");
        card.className = "portal";
        card.textContent =
            `${item.title} — Status: ${item.status}`;
        container.appendChild(card);
    });
}

// Admin: publish announcements
document.getElementById("announcementForm").addEventListener("submit", async e => {
    e.preventDefault();

    try {
        await api("/announcements", {
            method: "POST",
            body: JSON.stringify({
                title: document.getElementById("announcementTitle").value,
                content: document.getElementById("announcementContent").value
            })
        });

        alert("Announcement published!");
        e.target.reset();
    } catch (error) {
        alert(error.message);
    }
});

// Admin: view and assign complaints
async function loadAdminComplaints() {
    const items = await api("/admin/canteen/issues");
    const container = document.getElementById("adminComplaints");
    container.innerHTML = "";

    const staff = await api("/admin/staff");

    items.forEach(item => {
        const card = document.createElement("div");
        card.className = "portal";

        const title = document.createElement("h4");
        title.textContent = item.title;

        const description = document.createElement("p");
        description.textContent = item.description;

        const status = document.createElement("p");
        status.textContent = "Status: " + item.status;

        const select = document.createElement("select");
        select.innerHTML = '<option value="">Assign staff member</option>';

        staff.forEach(person => {
            const option = document.createElement("option");
            option.value = person.id;
            option.textContent = person.name;
            select.appendChild(option);
        });

        const assignButton = document.createElement("button");
        assignButton.textContent = "Assign";
        assignButton.onclick = async () => {
            if (!select.value) return alert("Select a staff member.");

            try {
                await api(`/admin/canteen/issues/${item.id}/assign`, {
                    method: "PATCH",
                    body: JSON.stringify({ staff_id: Number(select.value) })
                });
                alert("Complaint assigned!");
                await loadAdminComplaints();
            } catch (error) {
                alert(error.message);
            }
        };

        card.append(title, description, status, select, assignButton);
        container.appendChild(card);
    });
}

async function loadStaff() {
    const staff = await api("/admin/staff");
    const container = document.getElementById("staffList");
    container.innerHTML = "";

    staff.forEach(person => {
        const p = document.createElement("p");
        p.textContent = `${person.name} — ${person.email}`;
        container.appendChild(p);
    });
}

// Admin: create staff
document.getElementById("staffForm").addEventListener("submit", async e => {
    e.preventDefault();

    try {
        await api("/admin/staff", {
            method: "POST",
            body: JSON.stringify({
                name: document.getElementById("newStaffName").value,
                email: document.getElementById("newStaffEmail").value,
                password: document.getElementById("newStaffPassword").value,
                department: "Canteen"
            })
        });

        alert("Staff account created!");
        e.target.reset();
        await loadStaff();
    } catch (error) {
        alert(error.message);
    }
});

// Canteen staff: view all and assigned complaints
function renderStaffComplaints(items, containerId) {
    const container = document.getElementById(containerId);
    container.innerHTML = "";

    items.forEach(item => {
        const card = document.createElement("div");
        card.className = "portal";

        const title = document.createElement("h4");
        title.textContent = item.title;

        const description = document.createElement("p");
        description.textContent = item.description;

        const status = document.createElement("p");
        status.textContent = "Current status: " + item.status;

        const select = document.createElement("select");
        ["Pending", "In Progress", "Resolved"].forEach(value => {
            const option = document.createElement("option");
            option.value = value;
            option.textContent = value;
            if (value.toLowerCase() === String(item.status).toLowerCase()) {
                option.selected = true;
            }
            select.appendChild(option);
        });

        const remarks = document.createElement("textarea");
        remarks.placeholder = "Resolution remarks";

        const button = document.createElement("button");
        button.textContent = "Update Complaint";

        button.onclick = async () => {
            try {
                await api(`/canteen/issues/${item.id}`, {
                    method: "PATCH",
                    body: JSON.stringify({
                        status: select.value,
                        resolution_remarks: remarks.value
                    })
                });

                alert("Complaint updated!");
                await loadAllStaffComplaints();
                await loadAssignedComplaints();
            } catch (error) {
                alert(error.message);
            }
        };

        card.append(title, description, status, select, remarks, button);
        container.appendChild(card);
    });
}

async function loadAllStaffComplaints() {
    const items = await api("/canteen/issues/all");
    renderStaffComplaints(items, "allStaffComplaints");
}

async function loadAssignedComplaints() {
    const items = await api("/canteen/issues/assigned");
    renderStaffComplaints(items, "assignedComplaints");
}

// Logout
document.getElementById("logoutButton").addEventListener("click", () => {
    localStorage.removeItem("nexcampus_token");
    localStorage.removeItem("nexcampus_role");
    token = null;
    currentRole = null;
    document.getElementById("dashboard").classList.add("hidden");
    document.getElementById("authSection").classList.remove("hidden");
    showPortal("student");
});

// Restore an existing login
if (token && currentRole) {
    loadDashboard().catch(() => {
        localStorage.removeItem("nexcampus_token");
        localStorage.removeItem("nexcampus_role");
        token = null;
        currentRole = null;
        document.getElementById("authSection").classList.remove("hidden");
        document.getElementById("dashboard").classList.add("hidden");
    });
} else {
    showPortal("student");
}



// ---------------- CANTEEN MENU MANAGEMENT ----------------


async function loadMenu(containerId, staffMode = false) {
    const container = document.getElementById(containerId);
    if (!container) return;

    try {
        const items = await api("/canteen/menu");

        const searchText = !staffMode && containerId === "studentMenu"
            ? (document.getElementById("menuSearch")?.value || "").trim().toLowerCase()
            : "";

        const selectedCategory = !staffMode && containerId === "studentMenu"
            ? (document.getElementById("menuCategoryFilter")?.value || "").toLowerCase()
            : "";

        const filteredItems = items.filter(item => {
            const matchesSearch =
                (item.item_name || "").toLowerCase().includes(searchText) ||
                (item.description || "").toLowerCase().includes(searchText);

            const matchesCategory =
                !selectedCategory ||
                (item.category || "").toLowerCase() === selectedCategory;

            return matchesSearch && matchesCategory;
        });

        container.innerHTML = "";

        if (filteredItems.length === 0) {
            container.textContent = "No matching menu items found.";
            return;
        }

        filteredItems.forEach(item => {
            const card = document.createElement("div");
            card.className = "menu-item";

            const details = document.createElement("div");
            const heading = document.createElement("h3");
            heading.textContent = item.item_name;

            const description = document.createElement("p");
            description.textContent = item.description || "";

            const category = document.createElement("p");
            category.textContent = "Category: " + (item.category || "Other");

            const price = document.createElement("p");
            price.textContent = "Price: ₹" + item.price;

            const availability = document.createElement("p");
            availability.textContent = item.availability || "Available";
            availability.style.color =
                item.availability === "Available" ? "green" : "red";

            details.append(heading, description, category, price, availability);
            card.appendChild(details);

            if (staffMode) {
                const editButton = document.createElement("button");
                editButton.textContent = "Edit";
                editButton.onclick = () => editMenuItem(item);

                const deleteButton = document.createElement("button");
                deleteButton.textContent = "Delete";
                deleteButton.onclick = () => deleteMenuItem(item.id);

                card.append(editButton, deleteButton);
            }

            container.appendChild(card);
        });

    } catch (error) {
        container.textContent = "Unable to load menu: " + error.message;
    }
}

// Student menu
async function loadStudentMenu() {
    await loadMenu("studentMenu");
}


// ============ OVERALL CANTEEN FEEDBACK ============

const overallFeedbackForm = document.getElementById("overallFeedbackForm");

if (overallFeedbackForm) {
    overallFeedbackForm.addEventListener("submit", async function(event) {
        event.preventDefault();

        const message = document.getElementById("overallFeedbackMessage");

        const feedbackData = {
            food_quality: Number(document.getElementById("foodQuality").value),
            hygiene: Number(document.getElementById("hygieneRating").value),
            staff_service: Number(document.getElementById("staffService").value),
            overall_rating: Number(document.getElementById("overallRating").value),
            comments: document.getElementById("overallComments").value.trim()
        };

        try {
            const result = await api("/canteen/overall-feedback", {
                method: "POST",
                body: JSON.stringify(feedbackData)
            });

            message.textContent = result.message || "Feedback submitted successfully!";
            message.style.color = "green";
            overallFeedbackForm.reset();

        } catch (error) {
            message.textContent = error.message;
            message.style.color = "red";
        }
    });
}


// Safely display text entered by users
function escapeHTML(value) {
    return String(value ?? "").replace(/[&<>"']/g, function(char) {
        return {
            "&": "&amp;",
            "<": "&lt;",
            ">": "&gt;",
            '"': "&quot;",
            "'": "&#39;"
        }[char];
    });
}


// ============ STAFF: VIEW OVERALL CANTEEN FEEDBACK ============
async function loadOverallFeedback() {
    const container = document.getElementById("overallFeedbackList");
    if (!container) return;

    try {
        const feedbackList = await api("/canteen/overall-feedback");

        const analytics = document.getElementById("feedbackAnalytics");

        if (!feedbackList.length) {
            container.innerHTML = "<p>No student feedback received yet.</p>";
            if (analytics) {
                analytics.innerHTML = "<p>No feedback data available yet.</p>";
            }
            return;
        }

        if (analytics) {
            const average = field => (
                feedbackList.reduce((total, item) => total + Number(item[field] || 0), 0)
                / feedbackList.length
            ).toFixed(1);

            analytics.innerHTML = `
                <div class="menu-item">
                    <h4>Total Responses: ${feedbackList.length}</h4>
                    <p>Average Food Quality: ${average("food_quality")}/5</p>
                    <p>Average Hygiene: ${average("hygiene")}/5</p>
                    <p>Average Staff Service: ${average("staff_service")}/5</p>
                    <p><strong>Average Overall Experience: ${average("overall_rating")}/5</strong></p>
                </div>
            `;
        }

        container.innerHTML = feedbackList.map(item => `
            <div class="menu-item">
                <h4>${escapeHTML(item.student_name)}</h4>
                <p>Food Quality: ${item.food_quality}/5</p>
                <p>Hygiene: ${item.hygiene}/5</p>
                <p>Staff Service: ${item.staff_service}/5</p>
                <p><strong>Overall Rating: ${item.overall_rating}/5</strong></p>
                <p>Comments: ${escapeHTML(item.comments || "No comments")}</p>
                <small>${escapeHTML(String(item.created_at || ""))}</small>
            </div>
        `).join("");

    } catch (error) {
        container.innerHTML = `<p>${escapeHTML(error.message)}</p>`;
    }
}


// NEXCAMPUS ROLE-BASED SIDEBAR NAVIGATION
function updateDashboardNavigation(role) {
    document.querySelectorAll(".student-nav, .admin-nav, .canteen-nav")
        .forEach(link => link.style.display = "none");

    const roleClass = {
        student: ".student-nav",
        admin: ".admin-nav",
        canteen: ".canteen-nav"
    };

    document.querySelectorAll(roleClass[role] || "")
        .forEach(link => link.style.display = "block");
}

// Smooth scrolling and active navigation highlight
document.querySelectorAll("#dashboardNavigation .nav-link").forEach(link => {
    link.addEventListener("click", function(event) {
        const target = document.querySelector(this.getAttribute("href"));

        if (target) {
            event.preventDefault();
            target.scrollIntoView({ behavior: "smooth", block: "start" });

            document.querySelectorAll("#dashboardNavigation .nav-link")
                .forEach(item => item.classList.remove("active"));

            this.classList.add("active");
        }
    });
});

