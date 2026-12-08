"use strict";

/* EventSphere: existing Django APIs retained */
window.addEventListener("beforeunload", () => {
    console.trace("WHAT CAUSED THE PAGE TO RELOAD?");
});
const API_BASE_URL = "http://127.0.0.1:8000/api";
const API = {
    events: `${API_BASE_URL}/events/`,
    venues: `${API_BASE_URL}/venues/`,
    attendees: `${API_BASE_URL}/attendees/`,
        attendeeRegister: `${API_BASE_URL}/attendees/register/`,
    attendeeDetail: attendeeId =>
    `${API_BASE_URL}/attendees/${encodeURIComponent(attendeeId)}/`,
    resources: `${API_BASE_URL}/resources/`,
    vendors: `${API_BASE_URL}/vendors/`,
     expenses: `${API_BASE_URL}/expenses/`,
    budgetSummary: eventId =>
        `${API_BASE_URL}/budget-summary/${encodeURIComponent(eventId)}/`,
    sponsorships: `${API_BASE_URL}/sponsorships/`,
sponsorshipRevenue: `${API_BASE_URL}/sponsorship-revenue/`,
expenseApproval: expenseId =>
    `${API_BASE_URL}/expenses/${encodeURIComponent(expenseId)}/approval/`,
operationalForecast: `${API_BASE_URL}/operational-forecast/`,
notifications: `${API_BASE_URL}/notifications/`,

};

let events = [];
let resources = [];
let venues = [];
let vendors = [];
let calendarCursor = new Date();
let selectedCalendarDate = "";
let lastAvailability = null;

const $ = id => document.getElementById(id);
const getValue = (object, ...keys) => {
    for (const key of keys) {
        if (object && object[key] !== undefined && object[key] !== null) return object[key];
    }
    return "";
};
const escapeHTML = value => String(value ?? "").replace(/[&<>"']/g, c => ({
    "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"
})[c]);
const normalizeList = data => Array.isArray(data) ? data :
    Array.isArray(data?.results) ? data.results :
    Array.isArray(data?.data) ? data.data : [];
const formatDate = value => value ? String(value).slice(0, 10) : "";
const formatCurrency = value => Number(value || 0).toLocaleString("en-IN");
const showMessage = (id, message) => { if ($(id)) $(id).textContent = message; };

function getCookie(name) {
    for (const part of document.cookie.split(";")) {
        const cookie = part.trim();
        if (cookie.startsWith(name + "=")) return decodeURIComponent(cookie.slice(name.length + 1));
    }
    return "";
}
function getErrorMessage(data) {
    if (typeof data === "string") return /<html[\s>]|<!doctype html/i.test(data)
        ? "The server returned an HTML error page. Check the API URL." : data.slice(0, 300);
    if (data && typeof data === "object") return Object.entries(data).map(([key, value]) =>
        `${key}: ${Array.isArray(value) ? value.join(", ") : typeof value === "object" ? JSON.stringify(value) : value}`
    ).join(" | ");
    return "An unexpected error occurred.";
}
async function apiRequest(url, options = {}) {
    const headers = {
        Accept: "application/json",
    ...(options.body && !(options.body instanceof FormData)
    ? {"Content-Type": "application/json"}
    : {}), 
        ...(options.headers || {})
    };
    const csrf = getCookie("csrftoken");
    if (csrf) headers["X-CSRFToken"] = csrf;
    let response;
    try {
        response = await fetch(url, {...options, headers, credentials:"include"});
    } catch {
        throw new Error("Cannot connect to Django. Start the backend and check CORS settings.");
    }
    const text = await response.text();
    let data = null;
    if (text) { try { data = JSON.parse(text); } catch { data = text; } }
    if (!response.ok) throw new Error(`HTTP ${response.status}: ${getErrorMessage(data)}`);
    return data;
}
const itemUrl = (base, id) => `${base}${encodeURIComponent(id)}/`;

/* Events */
async function loadEvents() {
    const table = $("eventTable");
    if (table) table.innerHTML = '<tr><td colspan="8">Loading events...</td></tr>';
    try {
        events = normalizeList(await apiRequest(API.events));
        populateReportEventDropdown();
        populateNotificationEventDropdown();
        populateAttendeeEventDropdown();
        populateExpenseEventDropdown();
        renderDashboardOverview();
        renderEvents(events);
        updateStatistics();
        updateDashboardBudgetUtilization();
        renderCalendar();
        renderMonthlyEventsChart();
        renderEventStatusChart();
        await renderBudgetAnalyticsChart();
        await renderAttendeeAnalyticsChart();
        showMessage("eventMessage", "");
    } catch (error) {
        console.error("Could not load events:", error);
        if (table) table.innerHTML = '<tr><td colspan="8">Unable to load events. Check that Django is running.</td></tr>';
        showMessage("eventMessage", `Could not load events. ${error.message}`);
        updateStatistics();
    }
}

// Populate event dropdown in Notifications section
function populateNotificationEventDropdown() {
    const select = $("notificationEventSelect");
    if (!select) return;

    select.innerHTML = '<option value="">Select an event</option>';

    events.forEach(event => {
        const id = getValue(event, "id", "pk");
        const name = getValue(event, "name", "event_name", "title");

        const option = document.createElement("option");
        option.value = id;
        option.textContent = name;

        select.appendChild(option);
    });
}

function venueForEvent(event) {
    const venueId = getValue(event, "venue_id");
    const nested = getValue(event, "venue");
    const venue = venues.find(v => String(getValue(v, "id", "pk")) === String(venueId || (nested && typeof nested === "object" ? getValue(nested, "id", "pk") : nested)));
    return venue ? getValue(venue, "name", "venue_name", "title") :
        (nested && typeof nested === "object" ? getValue(nested, "name") : nested) || "—";
}
function statusClass(status) {
    const s = String(status || "Planned").toLowerCase();
    if (s.includes("cancel")) return "status-cancelled";
    if (s.includes("complete")) return "status-completed";
    if (s.includes("active")) return "status-active";
    if (s.includes("confirm")) return "status-confirmed";
    if (s.includes("pending")) return "status-pending";
    return "status-planned";
}
function displayTime(time) {
    if (!time) return "";
    const parts = String(time).slice(0,5).split(":");
    if (parts.length !== 2) return String(time);
    let hour = Number(parts[0]);
    const suffix = hour >= 12 ? "PM" : "AM";
    hour = hour % 12 || 12;
    return `${String(hour).padStart(2,"0")}:${parts[1]} ${suffix}`;
}
function renderEvents(list) {
    const table = $("eventTable");
    if (!table) return;
    if (!list.length) {
        table.innerHTML = '<tr><td colspan="8">No events found.</td></tr>';
        showMessage("eventCount", "Showing 0 events");
        return;
    }
    table.innerHTML = list.map((event, index) => {
        const id = getValue(event, "id", "pk");
        const name = getValue(event, "name", "event_name", "title");
        const type = getValue(event, "event_type", "type") || "Other";
        const date = formatDate(getValue(event, "date", "event_date"));
        const start = getValue(event, "start_time");
        const end = getValue(event, "end_time");
        const time = [displayTime(start), displayTime(end)].filter(Boolean).join(" – ");
        const status = getValue(event, "status") || "Planned";
        return `<tr>
            <td>${index + 1}</td>
            <td><strong>${escapeHTML(name)}</strong></td>
            <td><span class="type-badge">${escapeHTML(type)}</span></td>
            <td>${escapeHTML(date)}${time ? `<br><small>${escapeHTML(time)}</small>` : ""}</td>
            <td>${escapeHTML(venueForEvent(event))}</td>
            <td>${escapeHTML(getValue(event, "expected_attendees", "attendees"))}</td>
            <td><span class="status-badge ${statusClass(status)}">${escapeHTML(status)}</span></td>
            <td>
                <button class="button table-action" type="button" data-action="edit-event" data-id="${escapeHTML(id)}" aria-label="Edit event">✎</button>
                <button class="button table-action delete" type="button" data-action="delete-event" data-id="${escapeHTML(id)}" aria-label="Delete event">♲</button>
            </td>
        </tr>`;
    }).join("");
    showMessage("eventCount", `Showing ${list.length} of ${events.length} event(s)`);
}
function resetEventForm() {
    $("eventForm")?.reset();
    if ($("eventId")) $("eventId").value = "";
    if ($("eventFormTitle")) $("eventFormTitle").textContent = "Create New Event Schedule";
    if ($("saveEventButton")) $("saveEventButton").textContent = "✓ Schedule Event";
    showMessage("eventFormMessage", "");
    updateAvailabilitySummary();
}
async function saveEvent(event) {
    event.preventDefault();
    const form = $("eventForm");
    if (!form.reportValidity()) return;
    const id = $("eventId").value;
    const venueId = $("eventVenue").value;
    const payload = {
        name: $("eventName").value.trim(),
        event_type: $("eventType").value,
        date: $("eventDate").value,
        start_time: $("startTime").value,
        end_time: $("endTime").value,
        expected_attendees: Number($("expectedAttendees").value),
        budget: Number($("budget").value),
        status: $("eventStatus").value,
        venue_id: Number(venueId),
        description: $("description").value.trim()
    };
    if (!venueId) return showMessage("eventFormMessage", "Please select a venue.");
    if (!payload.start_time || !payload.end_time || payload.start_time >= payload.end_time) {
        return showMessage("eventFormMessage", "End time must be later than start time.");
    }
    if (payload.expected_attendees < 1 || payload.budget < 0) {
        return showMessage("eventFormMessage", "Enter valid attendee and budget values.");
    }
    const button = $("saveEventButton");
    button.disabled = true;
    try {
        await apiRequest(id ? itemUrl(API.events, id) : API.events, {
            method: id ? "PUT" : "POST", body: JSON.stringify(payload)
        });
        showMessage("eventFormMessage", id ? "Event updated successfully." : "Event scheduled successfully.");
        resetEventForm();
        await loadEvents();
    } catch (error) {
        console.error("Could not save event:", error);
        showMessage("eventFormMessage", `Could not save event. ${error.message}`);
    } finally { button.disabled = false; }
}
function editEvent(id) {
    const event = events.find(item => String(getValue(item, "id", "pk")) === String(id));
    if (!event) return showMessage("eventMessage", "Event not found.");
    $("eventId").value = getValue(event, "id", "pk");
    $("eventName").value = getValue(event, "name", "event_name", "title");
    $("eventType").value = getValue(event, "event_type", "type");
    $("eventDate").value = formatDate(getValue(event, "date", "event_date"));
    $("startTime").value = String(getValue(event, "start_time") || "").slice(0,5);
    $("endTime").value = String(getValue(event, "end_time") || "").slice(0,5);
    $("expectedAttendees").value = getValue(event, "expected_attendees", "attendees");
    $("budget").value = getValue(event, "budget");
    $("eventStatus").value = getValue(event, "status") || "Planned";
    $("description").value = getValue(event, "description");
    let venueId = getValue(event, "venue_id");
    if (!venueId) {
        const venue = event.venue;
        venueId = venue && typeof venue === "object" ? getValue(venue, "id", "pk") : venue;
    }
    $("eventVenue").value = venueId || "";
    showMessage("eventFormMessage", "");
    updateAvailabilitySummary();
    $("eventForm").scrollIntoView({behavior:"smooth", block:"center"});
}
async function deleteEvent(id) {
    if (!confirm("Are you sure you want to delete this event?")) return;
    try {
        await apiRequest(itemUrl(API.events, id), {method:"DELETE"});
        showMessage("eventMessage", "Event deleted successfully.");
        await loadEvents();
    } catch (error) {
        showMessage("eventMessage", `Could not delete event. ${error.message}`);
    }
}

/* Resources: preserve the existing resource API and fields */
function resourceValue(item, ...keys) { return getValue(item, ...keys); }

async function loadResources() {
    const body = $("resourceTableBody");
    if (!body) return;

    body.innerHTML = `
        <tr><td colspan="7">Loading resources...</td></tr>`;

    try {
        resources = normalizeList(await apiRequest(API.resources));
        renderDashboardOverview();

         renderResources();

const resourceCountElement = $("totalResourcesCount");

if (resourceCountElement) {
    resourceCountElement.textContent = resources.length;
}
const dashboardResourceCount = $("dashboardTotalResources");

if (dashboardResourceCount) {
    dashboardResourceCount.textContent = resources.length;
}
updateStatistics();

        showMessage(
            "resourceMessage",
            `${resources.length} resource(s) loaded.`
        );
    } catch (error) {
        console.error("Could not load resources:", error);

        body.innerHTML = `
            <tr>
                <td colspan="7">
                    Could not load resources. Check Django and the API URL.
                </td>
            </tr>`;

        showMessage(
            "resourceMessage",
            `Could not load resources: ${error.message}`
        );
    }
}


function renderResources() {
    const body = $("resourceTableBody");
    if (!body) return;

    if (!resources.length) {
        body.innerHTML = `
            <tr>
                <td colspan="7">No resources found. Add your first resource.</td>
            </tr>`;
    } else {
        body.innerHTML = resources.map((item, index) => {
            const id = getValue(item, "id", "pk");
            const name = getValue(item, "name", "resource_name", "title") || "—";
            const category = getValue(item, "category", "type") || "—";
            const total = Number(getValue(item, "total_quantity", "quantity") ?? 0);
            const available = Number(getValue(item, "available_quantity", "availableQuantity") ?? 0);
            const status = getValue(item, "availability", "status") || "Available";

            return `
                <tr>
                    <td>${index + 1}</td>
                    <td><strong>${escapeHTML(name)}</strong></td>
                    <td>${escapeHTML(category)}</td>
                    <td>${escapeHTML(total)}</td>
                    <td>${escapeHTML(available)}</td>
                    <td>${escapeHTML(status)}</td>
                    <td>
                        <button type="button"
                            class="button table-action"
                            data-action="edit-resource"
                            data-id="${escapeHTML(id)}">✎</button>
                        <button type="button"
                            class="button table-action delete"
                            data-action="delete-resource"
                            data-id="${escapeHTML(id)}">♲</button>
                    </td>
                </tr>`;
        }).join("");
    }

    if ($("resourceStatsTotalCount")) {
    $("resourceStatsTotalCount").textContent = resources.length;
}

    if ($("resourceTableCount")) {
        $("resourceTableCount").textContent =
            `Showing ${resources.length} resource(s)`;
    }
    updateStatistics();
    // Update resource statistics
if ($("resourceStatsTotalCount")) {
    $("resourceStatsTotalCount").textContent = resources.length;
}

if ($("availableResourcesCount")) {
    $("availableResourcesCount").textContent =
        resources.filter(item =>
            String(getValue(item, "availability", "status"))
                .toLowerCase() === "available"
        ).length;
}

if ($("inUseResourcesCount")) {
    $("inUseResourcesCount").textContent =
        resources.filter(item =>
            String(getValue(item, "availability", "status"))
                .toLowerCase() === "in use"
        ).length;
}

if ($("unavailableResourcesCount")) {
    $("unavailableResourcesCount").textContent =
        resources.filter(item =>
            String(getValue(item, "availability", "status"))
                .toLowerCase() === "unavailable"
        ).length;
}
}
// Handle Resource Edit and Delete button clicks



function openResourceForm() {
    const section = $("resourceFormSection");
    if (!section) return;

    section.hidden = false;
    section.scrollIntoView({
        behavior: "smooth",
        block: "center"
    });
}

function resetResourceForm() {
    $("resourceForm")?.reset();

    if ($("resourceId")) {
        $("resourceId").value = "";
    }

    if ($("resourceFormTitle")) {
        $("resourceFormTitle").textContent = "Add New Resource";
    }

    if ($("saveResourceButton")) {
        $("saveResourceButton").textContent = "Save Resource";
    }

    showMessage("resourceFormMessage", "");
}
 


async function saveResource(event) {
    event.preventDefault();

    const form = $("resourceForm");
    if (!form.reportValidity()) return;

    const id = $("resourceId").value.trim();
    const name = $("resourceName").value.trim();
    const total = Number($("resourceQuantity").value);
    const available = Number($("availableQuantity").value);

    if (!name) {
        return showMessage(
            "resourceFormMessage",
            "Please enter the resource name."
        );
    }

    if (
        !Number.isInteger(total) ||
        !Number.isInteger(available) ||
        total < 1 ||
        available < 0 ||
        available > total
    ) {
        return showMessage(
            "resourceFormMessage",
            "Available quantity must be between 0 and total quantity."
        );
    }

    const payload = {
        name: name,
        category: $("resourceCategory").value || "Other",
        total_quantity: total,
        available_quantity: available,
        availability: $("resourceAvailability").value || "Available",
        description: $("resourceDescription").value.trim()
    };

    const button = $("saveResourceButton");
    if (button) button.disabled = true;

    try {
        await apiRequest(
            id ? itemUrl(API.resources, id) : API.resources,
            {
                method: id ? "PUT" : "POST",
                body: JSON.stringify(payload)
            }
        );

        showMessage(
            "resourceMessage",
            id ? "Resource updated successfully." :
                "Resource added successfully."
        );

        resetResourceForm();
        $("resourceFormSection").hidden = true;
        await loadResources();

    } catch (error) {
        console.error("Could not save resource:", error);

        showMessage(
            "resourceFormMessage",
            `Could not save resource: ${error.message}`
        );

    } finally {
         if(button) button.disabled = false;
    }
}
function editResource(id) {
    const item = resources.find(resource =>
        String(getValue(resource, "id", "pk")) === String(id)
    );
    console.log("Clicked resource ID:", id);
    console.log("Resources loaded from API:", resources);

    if (!item) {
        showMessage("resourceMessage", "Resource not found.");
        console.error("Resource not found. ID:", id, "Resources:", resources);
        return;
    }

    console.log("Resource selected for editing:", item);
    console.log("Resource data as JSON:", JSON.stringify(item, null, 2));

    resetResourceForm();

    const fields = {
        resourceId: getValue(item, "id", "pk"),
        resourceName: getValue(item, "name", "resource_name", "title"),
        resourceCategory: getValue(item, "category", "type") || "Other",
        resourceQuantity: getValue(item, "total_quantity", "quantity"),
        availableQuantity: getValue(item, "available_quantity", "availableQuantity"),
        resourceAvailability: getValue(item, "availability", "status") || "Available",
        resourceDescription: getValue(item, "description")
    };

    Object.entries(fields).forEach(([fieldId, value]) => {
        const element = $(fieldId);

        if (element) {
            element.value = value ?? "";
        } else {
            console.error("Resource form field not found:", fieldId);
        }
    });

    if ($("resourceFormTitle")) {
        $("resourceFormTitle").textContent = "Edit Resource";
    }

    if ($("saveResourceButton")) {
        $("saveResourceButton").textContent = "Update Resource";
    }

    showMessage("resourceMessage", "");
    console.log("Resource form field check:");

[
    "resourceId",
    "resourceName",
    "resourceCategory",
    "resourceQuantity",
    "availableQuantity",
    "resourceAvailability",
    "resourceDescription"
].forEach(id => {
    const field = document.getElementById(id);

    console.log(
        id,
        field ? "FOUND" : "NOT FOUND",
        field ? field.value : ""
    );
});
    openResourceForm();
    console.log("After opening form:", {
    name: $("resourceName")?.value,
    category: $("resourceCategory")?.value,
    totalQuantity: $("resourceQuantity")?.value,
    availableQuantity: $("availableQuantity")?.value,
    availability: $("resourceAvailability")?.value
});

}


 

async function deleteResource(id) {
    if (!confirm("Are you sure you want to delete this resource?")) return;
    try {
        await apiRequest(itemUrl(API.resources, id), {method:"DELETE"});
        showMessage("resourceMessage", "Resource deleted successfully.");
        await loadResources();
    } catch (error) { showMessage("resourceMessage", `Could not delete resource: ${error.message}`); }
}

/* Venues */
/* ==========================================
   VENUES - MANAGEMENT AND EVENT DROPDOWN
========================================== */

function getVenueAvailability(venue) {
    return String(getValue(venue, "availability") || "Available").trim();
}

function updateVenueManagementStats() {
    const total = venues.length;

    const available = venues.filter(venue =>
        getVenueAvailability(venue).toLowerCase() === "available"
    ).length;

    const booked = venues.filter(venue =>
        getVenueAvailability(venue).toLowerCase() === "booked"
    ).length;

    const capacity = venues.reduce((sum, venue) =>
        sum + (Number(getValue(venue, "capacity")) || 0), 0
    );

    if ($("totalVenuesCount"))
        $("totalVenuesCount").textContent = total;

    if ($("venueAvailableCount"))
        $("venueAvailableCount").textContent = available;

    if ($("bookedVenuesCount"))
        $("bookedVenuesCount").textContent = booked;

    if ($("totalVenueCapacity"))
        $("totalVenueCapacity").textContent = capacity.toLocaleString("en-IN");

    // Preserve the existing dashboard statistic.
    if ($("availableVenuesCount"))
        $("availableVenuesCount").textContent = available;
}

function renderVenueTable(list = venues) {
    const table = $("venueTableBody");
    if (!table) return;

    if (!list.length) {
        table.innerHTML = `
            <tr><td colspan="7">No venues found.</td></tr>
        `;
    } else {
        table.innerHTML = list.map((venue, index) => {
            const id = getValue(venue, "id", "pk");
            const name = getValue(venue, "name", "venue_name", "title");
            const location = getValue(venue, "location");
            const capacity = Number(getValue(venue, "capacity")) || 0;
            const cost = Number(getValue(venue, "cost_per_day")) || 0;
            const availability = getVenueAvailability(venue);

            let statusClass = availability.toLowerCase();
            if (!["available", "booked", "unavailable"].includes(statusClass)) {
                statusClass = "unavailable";
            }

            return `
                <tr>
                    <td>${index + 1}</td>
                    <td><strong>${escapeHTML(name)}</strong></td>
                    <td>${escapeHTML(location)}</td>
                    <td>${capacity.toLocaleString("en-IN")}</td>
                    <td>${cost.toLocaleString("en-IN")}</td>
                    <td>
                        <span class="venue-status ${statusClass}">
                            ${escapeHTML(availability)}
                        </span>
                    </td>
                    <td>
                        <button type="button" class="venue-action"
                            data-venue-action="edit"
                            data-venue-id="${escapeHTML(id)}">Edit</button>
                        <button type="button" class="venue-action delete"
                            data-venue-action="delete"
                            data-venue-id="${escapeHTML(id)}">Delete</button>
                    </td>
                </tr>
            `;
        }).join("");
    }

    if ($("venueTableCount")) {
        $("venueTableCount").textContent =
            `Showing ${list.length} of ${venues.length} venues`;
    }
}

function searchVenueTable() {
    const query = ($("venueSearchInput")?.value || "").trim().toLowerCase();

    const filtered = venues.filter(venue => {
        const name = getValue(venue, "name", "venue_name", "title");
        const location = getValue(venue, "location");
        return `${name} ${location}`.toLowerCase().includes(query);
    });

    renderVenueTable(filtered);
}

function openVenueForm() {
    const section = $("venueFormSection");
    if (!section) return;

    section.hidden = false;
    section.scrollIntoView({ behavior: "smooth", block: "start" });
}

function resetVenueForm() {
    $("venueForm")?.reset();

    if ($("venueId")) $("venueId").value = "";
    if ($("venueFormTitle")) $("venueFormTitle").textContent = "Add Venue";
    if ($("saveVenueButton")) $("saveVenueButton").textContent = "Save Venue";

    showMessage("venueFormMessage", "");
}

function editVenue(id) {
    const venue = venues.find(item =>
        String(getValue(item, "id", "pk")) === String(id)
    );

    if (!venue) {
        showMessage("venueMessage", "Venue not found.");
        return;
    }

    $("venueId").value = getValue(venue, "id", "pk");
    $("venueName").value = getValue(venue, "name", "venue_name", "title");
    $("venueLocation").value = getValue(venue, "location");
    $("venueCapacity").value = getValue(venue, "capacity");
    $("venueCost").value = getValue(venue, "cost_per_day");
    $("venueAvailability").value = getVenueAvailability(venue);
    $("venueDescription").value = getValue(venue, "description");

    $("venueFormTitle").textContent = "Edit Venue";
    $("saveVenueButton").textContent = "Update Venue";

    showMessage("venueFormMessage", "");
    openVenueForm();
}

async function saveVenue(event) {
    event.preventDefault();

    const form = $("venueForm");
    if (!form.reportValidity()) return;

    const id = $("venueId").value.trim();
    const capacity = Number($("venueCapacity").value);
    const cost = Number($("venueCost").value);

    if (!Number.isInteger(capacity) || capacity < 1) {
        showMessage("venueFormMessage", "Capacity must be a positive whole number.");
        return;
    }

    if (!Number.isFinite(cost) || cost < 0) {
        showMessage("venueFormMessage", "Cost must be zero or greater.");
        return;
    }

    const payload = {
        name: $("venueName").value.trim(),
        location: $("venueLocation").value.trim(),
        capacity: capacity,
        cost_per_day: cost,
        availability: $("venueAvailability").value,
        description: $("venueDescription").value.trim()
    };

    const button = $("saveVenueButton");
    button.disabled = true;

    try {
        await apiRequest(id ? itemUrl(API.venues, id) : API.venues, {
            method: id ? "PUT" : "POST",
            body: JSON.stringify(payload)
        });

        resetVenueForm();
        $("venueFormSection").hidden = true;

        showMessage(
            "venueMessage",
            id ? "Venue updated successfully." : "Venue added successfully."
        );

        await loadVenues();
    } catch (error) {
        console.error("Could not save venue:", error);
        showMessage("venueFormMessage", `Could not save venue: ${error.message}`);
    } finally {
        button.disabled = false;
    }
}

async function deleteVenue(id) {
    const venue = venues.find(item =>
        String(getValue(item, "id", "pk")) === String(id)
    );

    const name = getValue(venue || {}, "name", "venue_name") || "this venue";

    if (!confirm(`Delete ${name}?`)) return;

    try {
        await apiRequest(itemUrl(API.venues, id), {
            method: "DELETE"
        });

        showMessage("venueMessage", "Venue deleted successfully.");
        await loadVenues();
    } catch (error) {
        console.error("Could not delete venue:", error);
        showMessage("venueMessage", `Could not delete venue: ${error.message}`);
    }
}

/* Load venues for both the management table and event dropdown. */

async function loadVenues() {
    const select = $("eventVenue");

    try {
        venues = normalizeList(await apiRequest(API.venues));
        renderDashboardOverview();

        // Keep the existing event scheduling dropdown working.
        if (select) {
            const previousValue = select.value;
            select.innerHTML = '<option value="">Select venue</option>';

            venues.forEach(venue => {
                const id = getValue(venue, "id", "pk");
                const name = getValue(venue, "name", "venue_name", "title");
                const capacity = getValue(venue, "capacity");

                const option = document.createElement("option");
                option.value = id;
                option.textContent = capacity !== ""
                    ? `${name} (Capacity: ${capacity})`
                    : name;

                select.appendChild(option);
            });

            if ([...select.options].some(option => option.value === previousValue)) {
                select.value = previousValue;
            }
        }

        updateVenueManagementStats();
        searchVenueTable();
        updateStatistics();
        updateAvailabilitySummary();

        showMessage("venueMessage", "");
    } catch (error) {
        console.error("Could not load venues:", error);

        if (select) {
            select.innerHTML = '<option value="">Could not load venues</option>';
        }

        if ($("venueTableBody")) {
            $("venueTableBody").innerHTML = `
                <tr>
                    <td colspan="7">Unable to load venues. Check the Django server.</td>
                </tr>
            `;
        }

        showMessage("venueMessage", `Could not load venues: ${error.message}`);
        showMessage("eventMessage", `Could not load venues: ${error.message}`);
    }
}

/* Venue Management button handlers */

document.addEventListener("DOMContentLoaded", () => {
    $("showAddVenue")?.addEventListener("click", () => {
        resetVenueForm();
        openVenueForm();
    });

    $("cancelVenueForm")?.addEventListener("click", () => {
        resetVenueForm();
        if ($("venueFormSection")) $("venueFormSection").hidden = true;
    });

    $("venueForm")?.addEventListener("submit", saveVenue);
    $("venueSearchInput")?.addEventListener("input", searchVenueTable);
    $("sponsorshipForm")?.addEventListener("submit", saveSponsorship);

    $("venueTableBody")?.addEventListener("click", event => {
        const button = event.target.closest("[data-venue-action]");

        if (!button) return;

        const id = button.dataset.venueId;

        if (button.dataset.venueAction === "edit") {
            editVenue(id);
        } else if (button.dataset.venueAction === "delete") {
            deleteVenue(id);
        }
    });
    // Dashboard Quick Action: Create Event
const quickCreateEvent = document.getElementById("quickCreateEvent");

if (quickCreateEvent) {
    quickCreateEvent.addEventListener("click", function () {
        const eventSection = document.getElementById("eventForm");

        if (typeof resetEventForm === "function") {
            resetEventForm();
        }

        if (eventSection) {
            eventSection.scrollIntoView({ behavior: "smooth"
                   });
        }
    });
}

// Dashboard Quick Action: Add Venue
const quickAddVenue = document.getElementById("quickAddVenue");

if (quickAddVenue) {
    quickAddVenue.addEventListener("click", function () {
        if (typeof openVenueForm === "function") {
            openVenueForm();
        }

        const venueSection = document.getElementById("venueFormSection");

        if (venueSection) {
            venueSection.scrollIntoView({ behavior: "smooth" });
        }
    });
    // Resource CRUD form handlers
const resourceForm = document.getElementById("resourceForm");

if (resourceForm && !resourceForm.dataset.handlersAttached) {
    resourceForm.dataset.handlersAttached = "true";

    resourceForm.addEventListener("submit", saveResource);
    
}

// Cancel Resource form
document.getElementById("cancelResourceForm")
    ?.addEventListener("click", cancelResourceForm);

}

// Dashboard Quick Action: Add Resource
const quickAddResource = document.getElementById("quickAddResource");

if (quickAddResource) {
    quickAddResource.addEventListener("click", function () {
        if (typeof openResourceForm === "function") {
            openResourceForm();
        }

        const resourceSection = document.getElementById("resourceFormSection");

        if (resourceSection) {
            resourceSection.scrollIntoView({ behavior: "smooth" });
        }
    });
}

});

/* =====================================
   BUDGET & EXPENSE TRACKING
===================================== */

let expenses = [];

function populateExpenseEventDropdown() {
    const select = $("expenseEventFilter");
    if (!select) return;

    const previousValue = select.value;
    select.innerHTML = '<option value="">Select an event</option>';

    events.forEach(event => {
        const option = document.createElement("option");
        option.value = getValue(event, "id", "pk");
        option.textContent = getValue(event, "name", "event_name", "title");
        select.appendChild(option);
    });

    if ([...select.options].some(option => option.value === previousValue)) {
        select.value = previousValue;
    }
}

async function loadExpenses(eventId) {
    const body = $("expenseTableBody");
    if (!body) return;

    if (!eventId) {
        body.innerHTML =
            '<tr><td colspan="7">Select an event to view expenses.</td></tr>';
        expenses = [];
        return;
    }

    body.innerHTML =
        '<tr><td colspan="7">Loading expenses...</td></tr>';

    try {
        expenses = normalizeList(
            await apiRequest(`${API.expenses}?event_id=${encodeURIComponent(eventId)}`)
        );

        renderExpenses();
    } catch (error) {
        console.error("Could not load expenses:", error);
        body.innerHTML =
            '<tr><td colspan="7">Could not load expenses.</td></tr>';
        showMessage("expenseMessage", error.message);
    }
}

async function loadBudgetSummary(eventId) {
    if (!eventId) return;

    try {
        const summary = await apiRequest(API.budgetSummary(eventId));

        $("totalBudget").textContent =
            `₹${formatCurrency(summary.total_budget)}`;

        $("totalExpenses").textContent =
            `₹${formatCurrency(summary.total_expenses)}`;

        $("remainingBudget").textContent =
            `₹${formatCurrency(summary.remaining_budget)}`;

        $("budgetUtilization").textContent =
            `${Number(summary.budget_utilization || 0).toFixed(2)}%`;

        showMessage("budgetSummaryMessage", summary.event_name || "");
    } catch (error) {
        console.error("Could not load budget summary:", error);
        showMessage("budgetSummaryMessage", error.message);
    }
}

function renderExpenses() {
    const body = $("expenseTableBody");
    if (!body) return;

    if (!expenses.length) {
        body.innerHTML =
            '<tr><td colspan="7">No expenses recorded for this event.</td></tr>';
        return;
    }

    body.innerHTML = expenses.map((expense, index) => `
        <tr>
            <td>${index + 1}</td>
            <td>${escapeHTML(expense.event_name || "—")}</td>
            <td>${escapeHTML(expense.category)}</td>
            <td>${escapeHTML(expense.description)}</td>
            <td>₹${formatCurrency(expense.amount)}</td>
            <td>${escapeHTML(formatDate(expense.expense_date))}</td>
            <td>
                <button type="button" class="button table-action"
                    data-action="edit-expense"
                    data-id="${escapeHTML(expense.id)}">Edit</button>
                <button type="button" class="button table-action delete"
                    data-action="delete-expense"
                    data-id="${escapeHTML(expense.id)}">Delete</button>
            </td>
        </tr>
    `).join("");
}

function resetExpenseForm() {
    $("expenseForm")?.reset();

    if ($("expenseId")) $("expenseId").value = "";
    if ($("expenseFormTitle"))
        $("expenseFormTitle").textContent = "Add New Expense";
    if ($("saveExpenseButton"))
        $("saveExpenseButton").textContent = "Add Expense";

    showMessage("expenseFormMessage", "");
}

function editExpense(id) {
    const expense = expenses.find(item => String(item.id) === String(id));
    if (!expense) {
        showMessage("expenseMessage", "Expense not found.");
        return;
    }

    $("expenseId").value = expense.id;
    $("expenseCategory").value = expense.category;
    $("expenseDescription").value = expense.description;
    $("expenseAmount").value = expense.amount;
    $("expenseDate").value = formatDate(expense.expense_date);

    $("expenseFormTitle").textContent = "Edit Expense";
    $("saveExpenseButton").textContent = "Update Expense";

    showMessage("expenseFormMessage", "");
    $("expenseForm").scrollIntoView({ behavior: "smooth", block: "center" });
}

async function saveExpense(event) {
    event.preventDefault();

    const form = $("expenseForm");
    if (!form.reportValidity()) return;

    const eventId = $("expenseEventFilter").value;
    if (!eventId) {
        showMessage("expenseFormMessage", "Please select an event first.");
        return;
    }

    const id = $("expenseId").value;
    const amount = Number($("expenseAmount").value);

    if (!Number.isFinite(amount) || amount < 0) {
        showMessage("expenseFormMessage", "Enter a valid expense amount.");
        return;
    }

    const payload = {
        event_id: Number(eventId),
        category: $("expenseCategory").value,
        description: $("expenseDescription").value.trim(),
        amount: amount,
        expense_date: $("expenseDate").value
    };

    const button = $("saveExpenseButton");
    button.disabled = true;

    try {
        await apiRequest(
            id ? itemUrl(API.expenses, id) : API.expenses,
            {
                method: id ? "PUT" : "POST",
                body: JSON.stringify(payload)
            }
        );

        showMessage(
            "expenseMessage",
            id ? "Expense updated successfully." : "Expense added successfully."
        );

        resetExpenseForm();
        await loadExpenses(eventId);
        await loadBudgetSummary(eventId);
        await updateDashboardBudgetUtilization();

    } catch (error) {
        console.error("Could not save expense:", error);
        showMessage("expenseFormMessage", error.message);
    } finally {
        button.disabled = false;
    }
}

async function deleteExpense(id) {
    if (!confirm("Are you sure you want to delete this expense?")) return;

    const eventId = $("expenseEventFilter").value;

    try {
        await apiRequest(itemUrl(API.expenses, id), {
            method: "DELETE"
        });

        showMessage("expenseMessage", "Expense deleted successfully.");

        await loadExpenses(eventId);
        await loadBudgetSummary(eventId);
        await updateDashboardBudgetUtilization();

    } catch (error) {
        showMessage("expenseMessage", error.message);
    }
}

/* Dashboard stats */

/* Dashboard Statistics */
function updateStatistics() {
    // Total events
    const total = events.length;

    // Upcoming events: today or later, excluding completed/cancelled
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const upcoming = events.filter(event => {
        const rawDate = getValue(event, "date", "event_date");
        if (!rawDate) return false;

        const eventDate = new Date(`${formatDate(rawDate)}T00:00:00`);
        const status = String(getValue(event, "status") || "")
            .toLowerCase();

        return !Number.isNaN(eventDate.getTime()) &&
            eventDate >= today &&
            !["completed", "cancelled"].includes(status);
    }).length;

    // Available venues
    const available = venues.filter(venue => {
        const status = String(getValue(venue, "availability") || "")
            .toLowerCase();

        return !status || status === "available";
    }).length;
    const totalBudget = events.reduce((sum, event) => {
    return sum + Number(event.budget || 0);
}, 0);

console.log("Total Budget:", totalBudget);
    // Total resources
    
    // Total resource types: count resource records
    // Total resource types: count resource records
    const resourceTotal = Array.isArray(resources)
    ? resources.length
    : 0;


    // New dashboard cards
    if ($("totalEventsCount"))
        $("totalEventsCount").textContent = total;

    if ($("upcomingEventsCount"))
        $("upcomingEventsCount").textContent = upcoming;

    if ($("availableVenuesCount"))
        $("availableVenuesCount").textContent = available;

    if ($("totalResourcesCount"))
        $("totalResourcesCount").textContent = resourceTotal;

    // Compatibility with existing elements
    if ($("totalEvents"))
        $("totalEvents").textContent = total;

    if ($("upcomingEvents"))
        $("upcomingEvents").textContent = upcoming;

    if ($("availableVenues"))
        $("availableVenues").textContent = available;

    if ($("resourceCount"))
        $("resourceCount").textContent = resourceTotal;
    renderDashboardOverview();
}
async function updateDashboardBudgetUtilization() {
    try {
        const totalBudget = events.reduce((sum, event) => {
            return sum + Number(event.budget || 0);
        }, 0);

        const allExpenses = normalizeList(
            await apiRequest(API.expenses)
        );

        const totalExpenses = allExpenses.reduce((sum, expense) => {
            return sum + Number(expense.amount || 0);
        }, 0);

        const utilization = totalBudget > 0
            ? (totalExpenses / totalBudget) * 100
            : 0;

        $("dashboardBudgetUtilization").textContent =
            `${utilization.toFixed(2)}%`;

        console.log("Dashboard Budget:", totalBudget);
        console.log("Dashboard Expenses:", totalExpenses);
        console.log("Dashboard Utilization:", utilization);

    } catch (error) {
        console.error("Budget utilization error:", error);
    }
}


/* Search table and global search */
function filterEvents(query) {
    const q = query.trim().toLowerCase();
    renderEvents(events.filter(event => [
        getValue(event,"name","event_name","title"), getValue(event,"event_type","type"),
        getValue(event,"status"), getValue(event,"date","event_date"), venueForEvent(event)
    ].join(" ").toLowerCase().includes(q)));
}
function searchGlobal() {
    const q = $("searchInput").value.trim().toLowerCase();
    if (!q) { renderEvents(events); return; }
    filterEvents(q);
}

/* Calendar */
function localDateString(year, month, day) {
    return `${year}-${String(month + 1).padStart(2,"0")}-${String(day).padStart(2,"0")}`;
}
function renderCalendar() {
    const days = $("calendarDays");
    if (!days) return;
    const year = calendarCursor.getFullYear(), month = calendarCursor.getMonth();
    $("calendarMonth").textContent = calendarCursor.toLocaleDateString("en-US", {month:"long", year:"numeric"});
    const firstWeekday = new Date(year, month, 1).getDay();
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const prevMonthDays = new Date(year, month, 0).getDate();
    let html = "";
    for (let i = 0; i < 42; i++) {
        let day, dateString, muted = false;
        if (i < firstWeekday) {
            day = prevMonthDays - firstWeekday + i + 1;
            dateString = localDateString(year, month - 1, day); muted = true;
        } else if (i >= firstWeekday + daysInMonth) {
            day = i - firstWeekday - daysInMonth + 1;
            dateString = localDateString(year, month + 1, day); muted = true;
        } else {
            day = i - firstWeekday + 1;
            dateString = localDateString(year, month, day);
        }
        const booked = events.some(event => formatDate(getValue(event,"date","event_date")) === dateString &&
            !["cancelled","completed"].includes(String(getValue(event,"status")).toLowerCase()));
        const selected = dateString === selectedCalendarDate;
        html += `<button type="button" class="calendar-day${muted ? " muted" : ""}${booked ? " booked" : ""}${selected ? " selected" : ""}" data-date="${dateString}" aria-label="${dateString}${booked ? ", event booked" : ""}" aria-pressed="${selected}">${day}</button>`;
    }
    days.innerHTML = html;
}
function setSelectedDate(date) {
    selectedCalendarDate = date;
    if ($("eventDate")) $("eventDate").value = date;
    const [year, month] = date.split("-").map(Number);
    calendarCursor = new Date(year, month - 1, 1);
    renderCalendar();
    updateAvailabilitySummary();
}
function updateAvailabilitySummary(conflict = null) {
    const date = $("eventDate")?.value || "";
    const start = $("startTime")?.value || "";
    const end = $("endTime")?.value || "";
    const venueId = $("eventVenue")?.value || "";
    const venue = venues.find(v => String(getValue(v,"id","pk")) === String(venueId));
    const name = venue ? getValue(venue,"name","venue_name","title") : "Not selected";
    const capacity = venue ? getValue(venue,"capacity") : "";
    const attendeeCount = Number($("expectedAttendees")?.value || 0);
    if ($("availabilityVenue")) $("availabilityVenue").textContent = name || "Not selected";
    if ($("availabilityTime")) $("availabilityTime").textContent = start && end ? `${displayTime(start)} – ${displayTime(end)}` : "Not selected";
    if ($("availabilityCapacity")) $("availabilityCapacity").textContent = capacity !== "" ? String(capacity) : "—";
    const panel = $("availabilityPanel");
    if (conflict === true || (capacity !== "" && attendeeCount > Number(capacity))) {
        panel?.classList.add("is-conflict");
        $("availabilityTitle").textContent = capacity !== "" && attendeeCount > Number(capacity) ? "Venue capacity exceeded" : "Potential booking conflict";
        $("availabilityText").textContent = capacity !== "" && attendeeCount > Number(capacity)
            ? `This venue holds ${capacity} attendees, but ${attendeeCount} were entered.`
            : "A booking may overlap this date and time. Please choose another slot.";
        $("availabilityIcon").textContent = "!";
    } else {
        panel?.classList.remove("is-conflict");
        $("availabilityTitle").textContent = date && start && end && venueId ? "Ready to check availability" : "Check venue availability";
        $("availabilityText").textContent = date && start && end && venueId
            ? "Select Check Availability to validate this booking with Django."
            : "Choose a date, time, and venue to check for conflicts.";
        $("availabilityIcon").textContent = "✓";
    }
}
async function checkAvailability() {
    const form = $("eventForm");
    if (!$("eventDate").value || !$("startTime").value || !$("endTime").value || !$("eventVenue").value) {
        showMessage("eventFormMessage", "Choose a date, start time, end time, and venue first.");
        updateAvailabilitySummary();
        return;
    }
    if ($("startTime").value >= $("endTime").value) {
        showMessage("eventFormMessage", "End time must be later than start time.");
        updateAvailabilitySummary(true);
        return;
    }
    const date = $("eventDate").value, start = $("startTime").value, end = $("endTime").value;
    const venueId = $("eventVenue").value;
    const ownId = $("eventId").value;
    const venue = venues.find(v => String(getValue(v,"id","pk")) === String(venueId));
    const capacity = venue ? getValue(venue,"capacity") : "";
    const attendees = Number($("expectedAttendees").value || 0);
    if (capacity !== "" && attendees > Number(capacity)) {
        updateAvailabilitySummary(true);
        return showMessage("eventFormMessage", `Venue capacity exceeded. Maximum capacity is ${capacity}, but ${attendees} attendees were entered.`);
    }
    // Check against already-loaded events for immediate feedback; Django remains authoritative on save.
    const conflict = events.some(item => {
        if (ownId && String(getValue(item,"id","pk")) === String(ownId)) return false;
        const status = String(getValue(item,"status")).toLowerCase();
        if (["cancelled","completed"].includes(status)) return false;
        if (formatDate(getValue(item,"date","event_date")) !== date) return false;
        const existingVenue = getValue(item,"venue_id") || (item.venue && typeof item.venue === "object" ? getValue(item.venue,"id","pk") : item.venue);
        if (String(existingVenue) !== String(venueId)) return false;
        const oldStart = String(getValue(item,"start_time") || "").slice(0,5);
        const oldEnd = String(getValue(item,"end_time") || "").slice(0,5);
        return oldStart && oldEnd && oldStart < end && oldEnd > start;
    });
    if (conflict) {
        updateAvailabilitySummary(true);
        showMessage("eventFormMessage", "Conflict detected: this venue is already booked during the selected time.");
        return;
    }
    lastAvailability = {date,start,end,venueId};
    updateAvailabilitySummary(false);
    $("availabilityTitle").textContent = "Venue Available!";
    $("availabilityText").textContent = "No conflicts found in the events currently loaded.";
    $("availabilityIcon").textContent = "✓";
    $("availabilityPanel").classList.remove("is-conflict");
    showMessage("eventFormMessage", "No conflict detected. You can schedule this event.");
}

/* Dashboard overview rendering */

function renderDashboardOverview() {
    // Upcoming events: today or later, excluding completed/cancelled.
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const upcoming = events
        .filter(event => {
            const date = formatDate(getValue(event, "date", "event_date"));
            if (!date) return false;

            const parsedDate = new Date(`${date}T00:00:00`);
            const status = String(getValue(event, "status") || "")
                .toLowerCase();

            return !Number.isNaN(parsedDate.getTime()) &&
                parsedDate >= today &&
                !status.includes("cancel") &&
                !status.includes("complete");
        })
        .sort((a, b) =>
            formatDate(getValue(a, "date", "event_date"))
                .localeCompare(formatDate(getValue(b, "date", "event_date")))
        );

    const upcomingBody = $("dashboardUpcomingEvents");

    if (upcomingBody) {
        upcomingBody.innerHTML = upcoming.length
            ? upcoming.slice(0, 5).map(event => {
                const date = formatDate(getValue(event, "date", "event_date"));
                const time = [
                    displayTime(getValue(event, "start_time")),
                    displayTime(getValue(event, "end_time"))
                ].filter(Boolean).join(" – ");

                return `<tr>
                    <td>${escapeHTML(getValue(event, "name", "event_name", "title") || "—")}</td>
                    <td>${escapeHTML(date)}<br>${escapeHTML(time || "Time not set")}</td>
                    <td>${escapeHTML(venueForEvent(event))}</td>
                    <td>${escapeHTML(getValue(event, "status") || "Planned")}</td>
                </tr>`;
            }).join("")
            : '<tr><td colspan="4">No upcoming events.</td></tr>';
    }

    // Next upcoming event.
    const nextElement = $("dashboardNextEvent");

    if (nextElement) {
        if (!upcoming.length) {
            nextElement.textContent = "No upcoming events scheduled.";
        } else {
            const event = upcoming[0];

            nextElement.innerHTML = `
                <strong>${escapeHTML(getValue(event, "name", "event_name", "title") || "Untitled event")}</strong>
                <p>Date: ${escapeHTML(formatDate(getValue(event, "date", "event_date")))}</p>
                <p>Time: ${escapeHTML(displayTime(getValue(event, "start_time")) || "Not set")}</p>
                <p>Venue: ${escapeHTML(venueForEvent(event))}</p>
                <p>Status: ${escapeHTML(getValue(event, "status") || "Planned")}</p>
            `;
        }
    }

    // Recent venues: show the latest records returned by the API.
    const venueBody = $("dashboardRecentVenues");

    if (venueBody) {
        venueBody.innerHTML = venues.length
            ? [...venues].slice(-5).reverse().map(venue => `
                <tr>
                    <td>${escapeHTML(getValue(venue, "name", "venue_name", "title") || "—")}</td>
                    <td>${escapeHTML(getValue(venue, "location") || "—")}</td>
                    <td>${escapeHTML(getValue(venue, "capacity") || 0)}</td>
                    <td>${escapeHTML(getValue(venue, "availability") || "Unknown")}</td>
                </tr>
            `).join("")
            : '<tr><td colspan="4">No venues found.</td></tr>';
    }

    // Resource overview.
    const resourceBody = $("dashboardResourceOverview");

    if (resourceBody) {
        resourceBody.innerHTML = resources.length
            ? resources.slice(0, 5).map(resource => {
                const total = Number(getValue(resource, "total_quantity", "quantity") || 0);
                const available = Number(getValue(resource, "available_quantity", "availableQuantity") || 0);

                return `<tr>
                    <td>${escapeHTML(getValue(resource, "name", "resource_name", "title") || "—")}</td>
                    <td>${escapeHTML(getValue(resource, "category", "type") || "—")}</td>
                    <td>${available} / ${total}</td>
                    <td>${escapeHTML(getValue(resource, "availability", "status") || "Unknown")}</td>
                </tr>`;
            }).join("")
            : '<tr><td colspan="4">No resources found.</td></tr>';
    }
}
// Budget & Expense Tracking handlers
$("expenseEventFilter")?.addEventListener("change", async () => {
    const eventId = $("expenseEventFilter").value;

    resetExpenseForm();

    if (!eventId) {
        expenses = [];
        $("expenseTableBody").innerHTML =
            '<tr><td colspan="7">Select an event to view expenses.</td></tr>';

        $("totalBudget").textContent = "₹0";
        $("totalExpenses").textContent = "₹0";
        $("remainingBudget").textContent = "₹0";
        $("budgetUtilization").textContent = "0%";
        showMessage("budgetSummaryMessage", "");
        return;
    }

    await loadExpenses(eventId);
    await loadBudgetSummary(eventId);
});

$("expenseForm")?.addEventListener("submit", saveExpense);

$("cancelExpenseForm")?.addEventListener("click", resetExpenseForm);


function initNavigation() {
    const links = document.querySelectorAll(
        ".sidebar [data-section]"
    );

    const panels = document.querySelectorAll(
        "main > .panel"
    );

    links.forEach(link => {
        link.addEventListener("click", event => {
            event.preventDefault();

            const sectionId = link.dataset.section;

            // Update sidebar active link
            links.forEach(item => {
                item.classList.remove("active");
            });

            link.classList.add("active");

            // Hide all dashboard sections
            panels.forEach(panel => {
                panel.classList.remove("active");
            });

            // Show selected section
            const selectedPanel =
                document.getElementById(sectionId);

            if (selectedPanel) {
                selectedPanel.classList.add("active");
            }

            // Update URL without scrolling to an anchor
            history.replaceState(null, "", `#${sectionId}`);
        });
    });
}

/* Initialize once; use one set of listeners for each form */
document.addEventListener("DOMContentLoaded", () => {
    selectedCalendarDate = $("eventDate")?.value || new Date().toISOString().slice(0,10);
    calendarCursor = new Date(`${selectedCalendarDate}T00:00:00`);

    if ($("eventDate") && !$("eventDate").value) $("eventDate").value = selectedCalendarDate;

    $("eventForm")?.addEventListener("submit", saveEvent);
    $("clearEventForm")?.addEventListener("click", resetEventForm);
    const resourceButton = $("showResourceForm");

if (resourceButton) {
    resourceButton.addEventListener("click", function () {
        resetResourceForm();
        console.log("Name field:", document.getElementById("resourceName"));
console.log("Quantity field:", document.getElementById("resourceQuantity"));

        const formSection = $("resourceFormSection");

        if (formSection) {
            formSection.hidden = false;
            formSection.scrollIntoView({
                behavior: "smooth",
                block: "center"
            });
        }
    });
}
    $("resourceForm")?.addEventListener("submit", saveResource);
    $("resourceForm")?.addEventListener("reset", () => setTimeout(resetResourceForm, 0));

    $("eventDate")?.addEventListener("change", () => {
        selectedCalendarDate = $("eventDate").value;
        if (selectedCalendarDate) {
            const [y,m] = selectedCalendarDate.split("-").map(Number);
            calendarCursor = new Date(y,m-1,1);
        }
        renderCalendar(); updateAvailabilitySummary();
    });
    ["startTime","endTime","eventVenue","attendees"].forEach(id => $(id)?.addEventListener("change", () => updateAvailabilitySummary()));
    $("prevMonth")?.addEventListener("click", () => { calendarCursor.setMonth(calendarCursor.getMonth()-1); renderCalendar(); });
    $("nextMonth")?.addEventListener("click", () => { calendarCursor.setMonth(calendarCursor.getMonth()+1); renderCalendar(); });
    $("calendarDays")?.addEventListener("click", event => {
        const button = event.target.closest("[data-date]");
        if (button) setSelectedDate(button.dataset.date);
    });
    $("checkAvailability")?.addEventListener("click", checkAvailability);
    $("scheduleFromPanel")?.addEventListener("click", () => $("eventForm")?.requestSubmit());
    $("eventTableSearch")?.addEventListener("input", e => filterEvents(e.target.value));
    $("searchInput")?.addEventListener("input", searchGlobal);
    $("refreshNotificationsBtn")?.addEventListener("click", loadNotificationHistory);
    $("sendEventReminderBtn")?.addEventListener("click", sendEventReminder);
    document.addEventListener("click", event => {
        const button = event.target.closest("button[data-action]");
        if (!button) return;
        const id = button.dataset.id;
        if (button.dataset.action === "edit-event") editEvent(id);
        if (button.dataset.action === "delete-event") deleteEvent(id);
        if (button.dataset.action === "edit-resource") editResource(id);
        if (button.dataset.action === "delete-resource") deleteResource(id);
        if (button.dataset.action === "edit-expense") editExpense(id);
if (button.dataset.action === "delete-expense") deleteExpense(id);
if (button.dataset.action === "approve-expense") {
    updateExpenseApproval(id, "Approved");
}

if (button.dataset.action === "reject-expense") {
    updateExpenseApproval(id, "Rejected");
}


    });
    initNavigation();
    const initialSection =
    window.location.hash.substring(1) || "dashboard";

const initialPanel = document.getElementById(initialSection);

if (initialPanel) {
    document.querySelectorAll("main > .panel")
        .forEach(panel => panel.classList.remove("active"));

    initialPanel.classList.add("active");

    document.querySelectorAll(".sidebar [data-section]")
        .forEach(link => {
            link.classList.toggle(
                "active",
                link.dataset.section === initialSection
            );
        });
}
    renderCalendar();
    updateAvailabilitySummary();
    loadEvents();
    loadVenues();
    loadResources();
    console.log("EventSphere scheduling dashboard initialized.");
});
// Load events into the Attendee Registration dropdown
function populateAttendeeEventDropdown() {
    const select = document.getElementById("attendeeEvent");

    if (!select) {
        console.error("attendeeEvent dropdown not found!");
        return;
    }

    select.innerHTML = '<option value="">Select an event</option>';

    events.forEach(event => {
        const option = document.createElement("option");
        option.value = event.id;
        option.textContent = event.name;
        select.appendChild(option);
    });

    console.log("Attendee event dropdown populated:", events.length);
}
function showAttendeeMessage(message, success = false) {
    const element = document.getElementById("attendeeMessage");

    if (!element) return;

    element.textContent = message;
    element.style.color = success ? "green" : "red";
}
function displayGeneratedTicket(ticket) {
    let container = document.getElementById("generatedTicket");

    if (!container) {
        container = document.createElement("div");
        container.id = "generatedTicket";

        const message = document.getElementById("attendeeMessage");

        if (message) {
            message.insertAdjacentElement("afterend", container);
        } else {
            attendeeForm.insertAdjacentElement("afterend", container);
        }
    }

    container.replaceChildren();
    container.style.display = "flex";
container.style.flexDirection = "column";
container.style.alignItems = "flex-start";
container.style.gap = "10px";
container.style.padding = "20px";
container.style.marginTop = "15px";
container.style.background = "#ffffff";
container.style.border = "1px solid #dbe3f0";
container.style.borderRadius = "12px";
container.style.maxWidth = "350px";

    const heading = document.createElement("h3");
    heading.textContent = "Your Digital Ticket";

    const ticketId = document.createElement("p");
    ticketId.textContent = `Ticket ID: ${ticket.ticket_id || "Not available"}`;

    container.append(heading, ticketId);
    if (ticket.qr_code) {
    const qrImage = document.createElement("img");

    qrImage.src = ticket.qr_code;
    qrImage.alt = "Digital Ticket QR Code";
    qrImage.style.width = "220px";
    qrImage.style.height = "220px";
    qrImage.style.objectFit = "contain";
    qrImage.style.display = "block";

    container.appendChild(qrImage);

    // Download QR Code button
    const downloadButton = document.createElement("button");

    downloadButton.type = "button";
    downloadButton.textContent = "⬇ Download QR Code";
    downloadButton.style.marginTop = "12px";

    downloadButton.addEventListener("click", async function () {
        try {
            const response = await fetch(ticket.qr_code);

            if (!response.ok) {
                throw new Error("Could not download QR code.");
            }

            const blob = await response.blob();
            const downloadUrl = URL.createObjectURL(blob);

            const link = document.createElement("a");
            link.href = downloadUrl;
            link.download = `${ticket.ticket_id || "digital-ticket"}.png`;

            document.body.appendChild(link);
            link.click();
            link.remove();

            URL.revokeObjectURL(downloadUrl);

        } catch (error) {
            console.error("QR download error:", error);
            alert("Could not download QR code. Please try again.");
        }
    });

    container.appendChild(downloadButton);
}

    
}


// =====================================
// ATTENDEE REGISTRATION
// =====================================

const attendeeForm = document.getElementById("attendeeForm");

if (attendeeForm && !attendeeForm.dataset.registrationAttached) {

    attendeeForm.dataset.registrationAttached = "true";

    attendeeForm.addEventListener("submit", async function (event) {

        event.preventDefault();

        if (!attendeeForm.reportValidity()) return;

        const button = attendeeForm.querySelector('button[type="submit"]');

        const payload = {
            full_name: document.getElementById("attendeeName").value.trim(),
            email: document.getElementById("attendeeEmail").value.trim(),
            phone: document.getElementById("attendeePhone").value.trim(),
            event_id: document.getElementById("attendeeEvent").value,
            category: document.getElementById("attendeeCategory").value
        };

        if (!payload.event_id) {
            showAttendeeMessage("Please select an event.");
            return;
        }

        try {
            if (button) button.disabled = true;

            showAttendeeMessage("Registering attendee...", true);

            const result = await apiRequest(
                `${API_BASE_URL}/attendees/register/`,
                {
                    method: "POST",
                    body: JSON.stringify(payload)
                }
            );
            showAttendeeMessage(
    result.message || "Attendee registered successfully!",
    true
);

displayGeneratedTicket(result);

attendeeForm.reset();

await loadAttendeeList();

console.log("Registration successful:", result);

            

        } catch (error) {

            console.error("Attendee registration error:", error);

            showAttendeeMessage(
                `Registration failed: ${error.message}`
            );

        } finally {
            if (button) button.disabled = false;
        }
    });
}


// =====================================
// ATTENDANCE STATISTICS
// =====================================

function updateAttendanceStats(attendees) {

    const total = attendees.length;

    const checkedIn = attendees.filter(
        attendee => attendee.attendance_status === "Present"
    ).length;

    const absent = attendees.filter(
        attendee => attendee.attendance_status === "Absent"
    ).length;

    const cancelled = attendees.filter(
        attendee => attendee.attendance_status === "Cancelled"
    ).length;

    document.getElementById("totalRegistered").textContent = total;
    document.getElementById("totalCheckedIn").textContent = checkedIn;
    document.getElementById("totalAbsent").textContent = absent;
    document.getElementById("totalCancelled").textContent = cancelled;
}


async function loadAttendeeList() {
    const tableBody = document.getElementById("attendeeTableBody");
    if (!tableBody) return;

    tableBody.innerHTML =
        '<tr><td colspan="7">Loading attendees...</td></tr>';

    try {
        const response = await fetch(`${API_BASE_URL}/attendees/`);

        if (!response.ok) {
            throw new Error(`Failed to load attendees (${response.status}).`);
        }

        const result = await response.json();
        const attendees = Array.isArray(result)
            ? result
            : (result.attendees || []);
            updateAttendanceStats(attendees);

        tableBody.replaceChildren();

        if (attendees.length === 0) {
            tableBody.innerHTML =
                '<tr><td colspan="8">No attendees registered yet.</td></tr>';
            return;
        }

        attendees.forEach(attendee => {
            const row = document.createElement("tr");

            const values = [
                attendee.id,
                attendee.full_name || "",
                attendee.email || "",
                attendee.phone || "",
                attendee.event_name || "",
                attendee.category || ""
            ];

            values.forEach(value => {
                const cell = document.createElement("td");
                cell.textContent = value ?? "";
                row.appendChild(cell);
            });

            // Actions column
            const actionsCell = document.createElement("td");

            const editButton = document.createElement("button");
            editButton.type = "button";
            editButton.textContent = "Edit";
            editButton.addEventListener("click", () => {
                editAttendee(attendee);
            });

            const deleteButton = document.createElement("button");
            deleteButton.type = "button";
            deleteButton.textContent = "Delete";
            deleteButton.style.marginLeft = "8px";
            deleteButton.addEventListener("click", () => {
                deleteAttendee(attendee);
            });

            actionsCell.append(editButton, deleteButton);
            row.appendChild(actionsCell);
            //attendance status column
            const attendanceCell = document.createElement("td");
            attendanceCell.textContent = attendee.attendance_status || "Absent";
            attendanceCell.className="attendance-status";   
            row.appendChild(attendanceCell);
            tableBody.appendChild(row);
        });
    } catch (error) {
        console.error("Attendee list error:", error);
        tableBody.innerHTML =
            '<tr><td colspan="8">Could not load attendees. Check the backend.</td></tr>';
    }
}
// Refresh attendee list when button is clicked
const refreshAttendeesButton =
    document.getElementById("refreshAttendees");

if (refreshAttendeesButton) {
    refreshAttendeesButton.addEventListener("click", loadAttendeeList);
}

// Load attendees when the page opens
loadAttendeeList();


async function editAttendee(attendee) {
    const full_name = prompt("Full Name:", attendee.full_name);
    if (full_name === null) return;

    const email = prompt("Email:", attendee.email);
    if (email === null) return;

    const phone = prompt("Phone:", attendee.phone);
    if (phone === null) return;

    const event_id = prompt(
        "Event ID (check /api/events/ if needed):",
        attendee.event_id
    );
    if (event_id === null) return;

    const category = prompt(
        "Category (VIP, Guest, Speaker, Sponsor, Volunteer):",
        attendee.category
    );
    if (category === null) return;

    try {
        const response = await fetch(
            `${API_BASE_URL}/attendees/${attendee.id}/`,
            {
                method: "PUT",
                headers: {
                    "Content-Type": "application/json"
                },
                body: JSON.stringify({
                    full_name: full_name.trim(),
                    email: email.trim(),
                    phone: phone.trim(),
                    event_id: event_id.trim(),
                    category: category.trim()
                })
            }
        );

        const result = await response.json();

        if (!response.ok) {
            throw new Error(
                result.error || "Could not update attendee."
            );
        }

        alert(result.message || "Attendee updated successfully!");
        await loadAttendeeList();

    } catch (error) {
        console.error("Edit attendee error:", error);
        alert(error.message);
    }
}


async function deleteAttendee(attendee) {
    const confirmed = confirm(
        `Delete attendee "${attendee.full_name}"? This cannot be undone.`
    );

    if (!confirmed) return;

    try {
        const response = await fetch(
            `${API_BASE_URL}/attendees/${attendee.id}/`,
            {
                method: "DELETE"
            }
        );

        const responseText = await response.text();

        const result = responseText
            ? JSON.parse(responseText)
            : {};

        if (!response.ok) {
            throw new Error(
                result.error || "Could not delete attendee."
            );
        }

        alert(result.message || "Attendee deleted successfully!");

        await loadAttendeeList();

    } catch (error) {
        console.error("Delete attendee error:", error);
        alert(error.message);
    }
}
// =====================================
// TICKET VERIFICATION
// =====================================

// =====================================
// TICKET VERIFICATION + QR SCANNER
// =====================================

console.log("Ticket verification JavaScript loaded!");

const ticketVerificationForm = $("ticketVerificationForm");
const verifyTicketInput = $("verifyTicketId");
const verifyTicketButton = $("verifyTicketButton");

let qrScanner = null;
let scannerRunning = false;
let verificationInProgress = false;

// Extract Ticket ID from QR code content
function extractTicketId(decodedText) {
    const scannedText = String(decodedText || "").trim();

    if (!scannedText) {
        throw new Error("QR code is empty.");
    }

    // Support JSON QR content
    try {
        const parsed = JSON.parse(scannedText);
        const id = parsed.ticket_id || parsed.ticketId;
        if (id) return String(id).trim();
    } catch {
        // QR content may simply be a Ticket ID or URL.
    }

    // Support URLs containing ticket_id
    try {
        const url = new URL(scannedText);
        const id = url.searchParams.get("ticket_id") ||
                   url.searchParams.get("ticketId");

        if (id) return id.trim();

        // Otherwise use the final URL path segment
        const lastPart = url.pathname.split("/").filter(Boolean).pop();
        if (lastPart) return decodeURIComponent(lastPart);
    } catch {
        // Not a URL; treat it as a direct Ticket ID.
    }

    return scannedText;
}

// Verify ticket using existing Django API
async function verifyTicket(ticketId) {
    const message = $("ticketVerificationMessage");
    const result = $("ticketVerificationResult");

    if (!ticketId) {
        message.textContent = "Please enter a Ticket ID.";
        message.style.color = "red";
        return;
    }

    if (verificationInProgress) return;

    verificationInProgress = true;
    verifyTicketButton.disabled = true;
    verifyTicketButton.textContent = "Verifying...";
    message.textContent = "";
    result.hidden = true;

    try {
        const csrfToken = getCookie("csrftoken");

        const response = await fetch(
            `${API_BASE_URL}/tickets/verify/`,
            {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    ...(csrfToken ? { "X-CSRFToken": csrfToken } : {})
                },
                credentials: "include",
                body: JSON.stringify({
                    ticket_id: ticketId
                })
            }
        );

        const data = await response.json();

        if (!response.ok && !data.message) {
            throw new Error("Server error during ticket verification.");
        }

        result.hidden = false;
        $("checkinPlaceholder").hidden = true;

        $("verifiedTicketId").textContent =
            data.ticket_id || ticketId;

        $("verifiedAttendeeName").textContent =
            data.name || "Not available";

        $("verifiedTicketStatus").textContent =
            data.status || "Invalid";

        const statusHeading = $("verificationStatus");

        if (response.ok && data.valid === true) {
            statusHeading.textContent = "✓ VALID TICKET";
            statusHeading.style.color = "green";

            message.textContent = data.message || "Ticket verified successfully.";
            message.style.color = "green";
        } else {
            statusHeading.textContent = "✕ VERIFICATION FAILED";
            statusHeading.style.color = "red";

            message.textContent =
                data.message || "Ticket verification failed.";

            message.style.color = "red";
        }

    } catch (error) {
        console.error("Ticket verification error:", error);

        message.textContent = error.message ||
            "Unable to connect to the server.";

        message.style.color = "red";

    } finally {
        verificationInProgress = false;
        verifyTicketButton.disabled = false;
        verifyTicketButton.textContent = "Verify Ticket";
    }
}

// Manual Ticket ID verification
if (ticketVerificationForm) {
    ticketVerificationForm.addEventListener("submit", function(event) {
        event.preventDefault();

        const ticketId = verifyTicketInput.value.trim();
        verifyTicket(ticketId);
    });
}

// Start QR scanner
$("startScannerButton")?.addEventListener("click", async function() {
    const scannerMessage = $("scannerMessage");

    if (typeof Html5Qrcode === "undefined") {
        scannerMessage.textContent =
            "QR scanner library not loaded. Check your HTML script link.";
        return;
    }

    try {
        if (!qrScanner) {
            qrScanner = new Html5Qrcode("qr-reader");
        }

        scannerMessage.textContent = "Starting camera...";

        await qrScanner.start(
            { facingMode: "environment" },
            {
                fps: 10,
                qrbox: { width: 250, height: 250 }
            },
            async function(decodedText) {
                if (!scannerRunning) return;

                scannerRunning = false;

                scannerMessage.textContent =
                    "QR code scanned! Verifying ticket...";

                $("startScannerButton").hidden = false;
                $("stopScannerButton").hidden = true;

                try {
                    await qrScanner.stop();
                } catch (error) {
                    console.warn("Could not stop scanner:", error);
                }

                try {
                    const ticketId = extractTicketId(decodedText);

                    verifyTicketInput.value = ticketId;

                    await verifyTicket(ticketId);

                    scannerMessage.textContent =
                        "Scanning completed.";

                } catch (error) {
                    scannerMessage.textContent =
                        `Could not read Ticket ID: ${error.message}`;
                }
            },
            function() {
                // Ignore normal camera scanning errors.
            }
        );

        scannerRunning = true;

        $("startScannerButton").hidden = true;
        $("stopScannerButton").hidden = false;

        scannerMessage.textContent =
            "Camera active. Point it at the ticket QR code.";

    } catch (error) {
        scannerRunning = false;

        scannerMessage.textContent =
            `Camera error: ${error.message}`;

        console.error("QR scanner error:", error);
    }
});

// Stop QR scanner
$("stopScannerButton")?.addEventListener("click", async function() {
    if (qrScanner && scannerRunning) {
        try {
            await qrScanner.stop();
            scannerRunning = false;

            $("scannerMessage").textContent = "Scanner stopped.";
            $("startScannerButton").hidden = false;
            $("stopScannerButton").hidden = true;

        } catch (error) {
            console.error("Scanner stop error:", error);
            $("scannerMessage").textContent =
                "Could not stop the scanner.";
        }
    }
});

// Reset verification result and prepare for next ticket
document.addEventListener("DOMContentLoaded", function () {

    const scanNextButton = document.getElementById("scanNextButton");

    if (!scanNextButton) {
        console.error("Scan Next button not found!");
        return;
    }

    scanNextButton.addEventListener("click", function () {

        console.log("SCAN NEXT BUTTON CLICKED");

        document.getElementById("ticketVerificationResult").hidden = true;
        document.getElementById("checkinPlaceholder").hidden = false;

        document.getElementById("ticketVerificationMessage").textContent = "";
        document.getElementById("scannerMessage").textContent = "";

        document.getElementById("verifyTicketId").value = "";

    });

});
// =====================================
// VENDOR MANAGEMENT
// =====================================

async function loadVendors() {
    const table = $("vendorTableBody");

    if (!table) return;

    table.innerHTML =
        '<tr><td colspan="8">Loading vendors...</td></tr>';

    try {
        vendors = normalizeList(await apiRequest(API.vendors));

        renderVendors();

        showMessage(
            "vendorMessage",
            `${vendors.length} vendor(s) loaded.`
        );

    } catch (error) {
        console.error("Could not load vendors:", error);

        table.innerHTML =
            '<tr><td colspan="8">Could not load vendors.</td></tr>';

        showMessage(
            "vendorMessage",
            `Could not load vendors: ${error.message}`
        );
    }
}

function renderVendors() {
    const tableBody = document.getElementById("vendorTableBody");
    const countLabel = document.getElementById("vendorTableCount");

    if (!tableBody) return;

    const searchText = (
        document.getElementById("vendorSearchInput")?.value || ""
    ).trim().toLowerCase();

    const category = (
        document.getElementById("vendorCategoryFilter")?.value || ""
    );

    const filteredVendors = vendors.filter(vendor => {
        const searchableText = [
            vendor.id,
            vendor.company_name,
            vendor.service_type,
            vendor.contact_person,
            vendor.email,
            vendor.phone
        ].join(" ").toLowerCase();

        return searchableText.includes(searchText) &&
            (!category || vendor.service_type === category);
    });

    const total = vendors.length;

    const active = vendors.filter(vendor =>
        vendor.approval_status === "Approved" &&
        vendor.contract_status === "Active"
    ).length;

    if (document.getElementById("vendorTotalCount"))
        document.getElementById("vendorTotalCount").textContent = total;

    if (document.getElementById("vendorActiveCount"))
        document.getElementById("vendorActiveCount").textContent = active;

    if (document.getElementById("vendorAssignedCount"))
        document.getElementById("vendorAssignedCount").textContent = "—";

    if (document.getElementById("vendorExpiringCount"))
        document.getElementById("vendorExpiringCount").textContent = "—";

    if (countLabel) {
        countLabel.textContent =
            `Showing ${filteredVendors.length} of ${total} vendors`;
    }

    if (filteredVendors.length === 0) {
        tableBody.innerHTML = `
            <tr>
                <td colspan="8" style="text-align:center;padding:25px;">
                    ${total === 0
                        ? "No vendors registered yet."
                        : "No vendors match your search."}
                </td>
            </tr>`;
        return;
    }

    tableBody.innerHTML = filteredVendors.map((vendor, index) => {
        const approvalClass =
            vendor.approval_status === "Approved" ? "status-active" :
            vendor.approval_status === "Rejected" ? "status-unavailable" :
            "status-pending";

        const contractClass =
            vendor.contract_status === "Active" ? "status-active" :
            ["Expired", "Terminated"].includes(vendor.contract_status)
                ? "status-unavailable"
                : "status-pending";

        return `
            <tr>
                <td>${index + 1}</td>

                <td>
                    <strong>${escapeHTML(vendor.company_name)}</strong>
                </td>

                <td>${escapeHTML(vendor.service_type)}</td>

                <td>${escapeHTML(vendor.contact_person)}</td>

                <td>${escapeHTML(vendor.email)}</td>

                <td>${escapeHTML(vendor.phone)}</td>

                <td>
                    <span class="status-badge ${approvalClass}">
                        ${escapeHTML(vendor.approval_status)}
                    </span>
                </td>

                <td>
                    <span class="status-badge ${contractClass}">
                        ${escapeHTML(vendor.contract_status)}
                    </span>
                </td>
            </tr>
        `;
    }).join("");
}

function openVendorForm() {
    const section = $("vendorFormSection");

    if (!section) return;

    section.hidden = false;

    section.scrollIntoView({
        behavior: "smooth",
        block: "center"
    });
}


function resetVendorForm() {
    $("vendorForm")?.reset();

    showMessage("vendorFormMessage", "");
}


async function saveVendor(event) {
    event.preventDefault();

    const form = $("vendorForm");

    if (!form.reportValidity()) return;

    const button = $("saveVendorButton");

    button.disabled = true;

    try {
        const formData = new FormData(form);

        const result = await apiRequest(API.vendors, {
            method: "POST",
            body: formData
        });

        showMessage(
            "vendorFormMessage",
            result.message || "Vendor registered successfully!"
        );

        resetVendorForm();

        $("vendorFormSection").hidden = true;

        await loadVendors();

    } catch (error) {
        console.error("Vendor registration error:", error);

        showMessage(
            "vendorFormMessage",
            `Could not register vendor: ${error.message}`
        );

    } finally {
        button.disabled = false;
    }
}


// Vendor event handlers
document.addEventListener("DOMContentLoaded", () => {

    $("showVendorForm")?.addEventListener("click", () => {
        resetVendorForm();
        openVendorForm();
    });

    $("cancelVendorForm")?.addEventListener("click", () => {
        resetVendorForm();

        if ($("vendorFormSection")) {
            $("vendorFormSection").hidden = true;
        }
    });

    $("vendorForm")?.addEventListener("submit", saveVendor);

    // Dashboard quick action
    $("quickAddVendor")?.addEventListener("click", () => {
        resetVendorForm();
        openVendorForm();

        const vendorSection = $("vendors");

        if (vendorSection) {
            vendorSection.classList.add("active");
        }

        document.querySelectorAll(".sidebar [data-section]")
            .forEach(link => {
                link.classList.toggle(
                    "active",
                    link.dataset.section === "vendors"
                );
            });
    });

    loadVendors();
});
// Vendor dashboard search and category filter
document.addEventListener("DOMContentLoaded", function () {

    const searchInput = document.getElementById("vendorSearchInput");
    const categoryFilter = document.getElementById("vendorCategoryFilter");

    if (searchInput) {
        searchInput.addEventListener("input", renderVendors);
    }

    if (categoryFilter) {
        categoryFilter.addEventListener("change", renderVendors);
    }

    const cancelBottom = document.getElementById("cancelVendorFormBottom");

    if (cancelBottom) {
        cancelBottom.addEventListener("click", function () {
            const formSection = document.getElementById("vendorFormSection");
            const form = document.getElementById("vendorForm");

            if (form) form.reset();
            if (formSection) formSection.hidden = true;
        });
    }

});
// ======================================
// VENDOR ASSIGNMENT MODULE
// ======================================

document.addEventListener("DOMContentLoaded", () => {

    const assignmentForm =
        document.getElementById("vendorAssignmentForm");

    if (!assignmentForm) return;

    const eventSelect =
        document.getElementById("assignmentEvent");

    const vendorSelect =
        document.getElementById("assignmentVendor");

    const message =
        document.getElementById("assignmentMessage");

    const table =
        document.getElementById("vendorAssignmentTable");

    const BASE = "http://127.0.0.1:8000/api";

    async function loadAssignmentOptions() {
        try {
            const [eventResponse, vendorResponse] =
                await Promise.all([
                    fetch(`${BASE}/events/`),
                    fetch(`${BASE}/vendors/`)
                ]);

            if (!eventResponse.ok || !vendorResponse.ok) {
                throw new Error("Could not load events or vendors.");
            }

            const events = await eventResponse.json();
            const vendors = await vendorResponse.json();

            eventSelect.innerHTML =
                '<option value="">Select Event</option>';

            events.forEach(event => {
                const option = document.createElement("option");
                option.value = event.id;
                option.textContent = event.name;
                eventSelect.appendChild(option);
            });

            vendorSelect.innerHTML =
                '<option value="">Select Approved Vendor</option>';

            vendors
                .filter(vendor =>
                    vendor.approval_status === "Approved" &&
                    vendor.contract_status === "Active"
                )
                .forEach(vendor => {
                    const option = document.createElement("option");
                    option.value = vendor.id;
                    option.textContent =
                        `${vendor.company_name} - ${vendor.service_type}`;
                    vendorSelect.appendChild(option);
                });

        } catch (error) {
            message.textContent = error.message;
            message.style.color = "red";
        }
    }


async function loadVendorAssignments() {
    try {
        const response = await fetch(`${BASE}/vendor-assignments/`);

        if (!response.ok) {
            throw new Error("Could not load assignments.");
        }

        const assignments = await response.json();
        table.innerHTML = "";

        if (assignments.length === 0) {
            table.innerHTML = `
                <tr><td colspan="6">No vendor assignments yet.</td></tr>`;
            return;
        }

        assignments.forEach(item => {
            const row = document.createElement("tr");

            [
                item.event_name,
                item.company_name,
                item.service_type,
                Number(item.assignment_cost).toFixed(2),
                item.status
            ].forEach(value => {
                const cell = document.createElement("td");
                cell.textContent = value ?? "";
                row.appendChild(cell);
            });

            // Actions column
            const actionsCell = document.createElement("td");

            const editButton = document.createElement("button");
            editButton.type = "button";
            editButton.textContent = "Edit";
            editButton.className = "button table-action";
            editButton.addEventListener("click", async () => {
                const cost = prompt(
                    "Enter updated assignment cost:",
                    item.assignment_cost
                );

                if (cost === null) return;

                const status = prompt(
                    "Enter status: Pending, Confirmed, Completed, Cancelled",
                    item.status
                );

                if (status === null) return;

                const validStatuses = [
                    "Pending", "Confirmed", "Completed", "Cancelled"
                ];

                if (!validStatuses.includes(status.trim())) {
                    alert("Invalid status.");
                    return;
                }

                try {
                    const updateResponse = await fetch(
                        `${BASE}/vendor-assignments/${item.id}/`,
                        {
                            method: "PUT",
                            headers: {
                                "Content-Type": "application/json"
                            },
                            body: JSON.stringify({
                                assignment_cost: cost,
                                status: status.trim()
                            })
                        }
                    );

                    const result = await updateResponse.json();

                    if (!updateResponse.ok) {
                        throw new Error(
                            result.message || "Update failed."
                        );
                    }

                    alert(result.message);
                    await loadVendorAssignments();

                } catch (error) {
                    alert(error.message);
                }
            });

            const deleteButton = document.createElement("button");
            deleteButton.type = "button";
            deleteButton.textContent = "Delete";
            deleteButton.className = "button table-action delete";

            deleteButton.addEventListener("click", async () => {
                if (!confirm(
                    `Delete ${item.company_name} assignment for ${item.event_name}?`
                )) return;

                try {
                    const deleteResponse = await fetch(
                        `${BASE}/vendor-assignments/${item.id}/`,
                        { method: "DELETE" }
                    );

                    const result = await deleteResponse.json();

                    if (!deleteResponse.ok) {
                        throw new Error(
                            result.message || "Delete failed."
                        );
                    }

                    alert(result.message);
                    await loadVendorAssignments();

                } catch (error) {
                    alert(error.message);
                }
            });

            actionsCell.append(editButton, deleteButton);
            row.appendChild(actionsCell);
            table.appendChild(row);
        });

    } catch (error) {
        table.innerHTML = `
            <tr><td colspan="6">${error.message}</td></tr>`;
    }
}
    // Load data when the page opens
    loadAssignmentOptions();
    loadVendorAssignments();
});

/* =====================================
   EVENTSPHERE DASHBOARD API TEST
===================================== */

async function runDashboardApiTest() {

    const statusBadge = $("dashboardApiStatus");
    const resultBox = $("dashboardApiResult");
    const icon = $("dashboardApiIcon");
    const title = $("dashboardApiTitle");
    const message = $("dashboardApiMessage");
    const responseBox = $("dashboardApiResponse");
    const button = $("runDashboardApiTest");

    if (!statusBadge || !responseBox) return;

    statusBadge.textContent = "Testing...";
    statusBadge.className = "api-status-badge is-loading";

    if (button) button.disabled = true;
    if (icon) icon.textContent = "...";
    if (title) title.textContent = "Checking Event API...";
    if (message) message.textContent = "Sending request to Django...";

    responseBox.textContent = "Waiting for response...";
    resultBox?.classList.remove("is-error");

    try {

        // Send a REAL GET request to Django
        const response = await fetch(API.events, {
            method: "GET",
            headers: {
                "Accept": "application/json"
            },
            credentials: "include"
        });

        const responseText = await response.text();

        let data;

        try {
            data = responseText ? JSON.parse(responseText) : null;
        } catch {
            data = responseText;
        }

        if (!response.ok) {
            throw new Error(
                `HTTP ${response.status}: ${
                    typeof data === "string"
                        ? data.slice(0, 250)
                        : JSON.stringify(data)
                }`
            );
        }

        const eventList = normalizeList(data);

        statusBadge.textContent =
            `${response.status} ${response.statusText || "OK"}`;

        statusBadge.className = "api-status-badge is-success";

        if (icon) icon.textContent = "✓";

        if (title) {
            title.textContent = "Event API Working!";
        }

        if (message) {
            message.textContent =
                `Successfully retrieved ${eventList.length} event(s).`;
        }

        // Display actual response data
        responseBox.textContent =
            JSON.stringify(
                Array.isArray(data) ? data.slice(0, 2) : data,
                null,
                2
            );

    } catch (error) {

        const isHttpError = error.message.startsWith("HTTP ");

        statusBadge.textContent = isHttpError
            ? error.message.split(":")[0]
            : "API OFFLINE";

        statusBadge.className = "api-status-badge is-error";

        if (icon) icon.textContent = "!";

        if (title) {
            title.textContent = "Event API Unavailable!";
        }

        if (message) {
            message.textContent = error.message;
        }

        responseBox.textContent = JSON.stringify({
            error: error.message
        }, null, 2);

        resultBox?.classList.add("is-error");

    } finally {

        if (button) button.disabled = false;

    }
}


// Connect the Test API button and run an initial test
document.addEventListener("DOMContentLoaded", () => {

    $("runDashboardApiTest")?.addEventListener(
        "click",
        runDashboardApiTest
    );

   

});

/* ==========================================
   EVENTSPHERE - MINI POSTMAN API TESTER
   Supports GET, POST, PUT and DELETE
========================================== */

async function sendDashboardCrudRequest() {

    const method = $("apiCrudMethod")?.value || "GET";
    const endpointInput = $("apiCrudEndpoint");
    const bodyInput = $("apiCrudBody");
    const statusOutput = $("apiCrudStatus");
    const responseOutput = $("apiCrudResponse");
    const sendButton = $("runApiCrudRequest");

    if (!endpointInput || !statusOutput || !responseOutput) {
        console.error("API tester HTML elements were not found.");
        return;
    }

    const endpoint = endpointInput.value.trim().replace(/^\/+/, "");

    if (!endpoint) {
        statusOutput.textContent = "Please enter an endpoint.";
        return;
    }

    let requestUrl;

    try {
        // Only allow requests to this project's Django API.
        const apiRoot = new URL(
            `${API_BASE_URL.replace(/\/+$/, "")}/`
        );

        if (
            endpoint.includes("://") ||
            endpoint.includes("\\") ||
            endpoint.split("?")[0].split("/").includes("..")
        ) {
            throw new Error("Enter a relative API endpoint, such as events/.");
        }

        requestUrl = new URL(endpoint, apiRoot);

        if (
            requestUrl.origin !== apiRoot.origin ||
            !requestUrl.pathname.startsWith(apiRoot.pathname)
        ) {
            throw new Error("Requests are limited to the EventSphere API.");
        }

    } catch (error) {
        statusOutput.textContent = "Invalid endpoint";
        responseOutput.textContent = error.message;
        return;
    }

    // Require confirmation before sending DELETE requests.
    if (method === "DELETE") {
        const confirmed = confirm(
            "Are you sure you want to send this DELETE request?\n\n" +
            "Endpoint: " + endpoint
        );

        if (!confirmed) return;
    }

    const headers = {
        "Accept": "application/json"
    };

    const options = {
        method: method,
        headers: headers,
        credentials: "include"
    };

    // POST and PUT require one valid JSON object.
    if (method === "POST" || method === "PUT") {

        const bodyText = bodyInput?.value.trim();

        if (!bodyText) {
            statusOutput.textContent = "Request body required";
            responseOutput.textContent =
                "Enter JSON data before sending a POST or PUT request.";
            return;
        }

        let jsonBody;

        try {
            jsonBody = JSON.parse(bodyText);
        } catch {
            statusOutput.textContent = "Invalid JSON";
            responseOutput.textContent =
                "Check your JSON syntax, commas, quotation marks and braces.";
            return;
        }

        if (
            jsonBody === null ||
            Array.isArray(jsonBody) ||
            typeof jsonBody !== "object"
        ) {
            statusOutput.textContent = "Invalid JSON data";
            responseOutput.textContent =
                "Enter a JSON object containing event fields.";
            return;
        }

        headers["Content-Type"] = "application/json";
        options.body = JSON.stringify(jsonBody);
    }

    // Include Django CSRF token when available.
    const csrfToken = getCookie("csrftoken");

    if (csrfToken) {
        headers["X-CSRFToken"] = csrfToken;
    }

    if (sendButton) sendButton.disabled = true;

    statusOutput.textContent = "Sending request...";
    statusOutput.className = "api-crud-status is-loading";
    responseOutput.textContent = "Waiting for Django response...";

    try {

        const response = await fetch(requestUrl, options);

        const responseText = await response.text();

        let responseData = responseText;

        if (responseText) {
            try {
                responseData = JSON.parse(responseText);
            } catch {
                // Keep plain-text responses readable.
            }
        }

        statusOutput.textContent =
            `HTTP ${response.status} ${response.statusText}`;

        statusOutput.className = response.ok
            ? "api-crud-status is-success"
            : "api-crud-status is-error";

        responseOutput.textContent = responseText
            ? typeof responseData === "string"
                ? responseData
                : JSON.stringify(responseData, null, 2)
            : "(The server returned an empty response body.)";

    } catch (error) {

        statusOutput.textContent = "Connection Error";
        statusOutput.className = "api-crud-status is-error";

        responseOutput.textContent = JSON.stringify({
            error: error.message,
            help: "Check that Django is running and the API is reachable."
        }, null, 2);

    } finally {

        if (sendButton) sendButton.disabled = false;

    }
}


// Connect the Send Request button.
document.addEventListener("DOMContentLoaded", () => {

    $("runApiCrudRequest")?.addEventListener(
        "click",
        sendDashboardCrudRequest
    );

});

// ==========================================
// SPONSORSHIP - LOAD EVENTS
// ==========================================

async function loadSponsorshipEvents() {
    const eventSelect = $("sponsorEvent");

    if (!eventSelect) return;

    try {
        const events = await apiRequest(API.events);

        eventSelect.innerHTML =
            '<option value="">Select Event</option>';

        events.forEach(event => {
            const option = document.createElement("option");

            option.value = event.id;
            option.textContent = event.name;

            eventSelect.appendChild(option);
        });

    } catch (error) {
        console.error("Error loading sponsorship events:", error);
    }
}

// ==========================================
// SPONSORSHIP - REGISTER NEW SPONSOR
// ==========================================

async function saveSponsorship(event) {
    event.preventDefault();

    const sponsorData = {
        event_id: $("sponsorEvent").value,
        sponsor_name: $("sponsorName").value.trim(),
        contact_person: $("sponsorContact").value.trim(),
        email: $("sponsorEmail").value.trim(),
        phone: $("sponsorPhone").value.trim(),
        amount: $("sponsorAmount").value,
        category: $("sponsorCategory").value,
        payment_status: $("sponsorPaymentStatus").value
    };

    const message = $("sponsorshipMessage");
    const button = $("saveSponsorshipButton");

    try {
        button.disabled = true;
        button.textContent = "Saving...";

        const response = await apiRequest(API.sponsorships, {
            method: "POST",
            headers: {
                "Content-Type": "application/json"
            },
            body: JSON.stringify(sponsorData)
        });

        message.textContent = response.message ||
            "Sponsor registered successfully.";

        message.style.color = "green";

        $("sponsorshipForm").reset();

        await loadSponsorshipEvents();
        await loadSponsorships();
        await loadSponsorshipRevenue();

    } catch (error) {
        console.error("Sponsorship registration error:", error);

        message.textContent =
            error.message || "Unable to register sponsor.";

        message.style.color = "red";

    } finally {
        button.disabled = false;
        button.textContent = "Register Sponsor";
    }
}

// ==========================================
// SPONSORSHIP - DISPLAY SPONSORS
// ==========================================

async function loadSponsorships() {
    const tableBody = $("sponsorshipTableBody");

    if (!tableBody) return;

    try {
        const sponsorships = await apiRequest(API.sponsorships);

        tableBody.innerHTML = "";

        if (!sponsorships.length) {
            tableBody.innerHTML = `
                <tr>
                    <td colspan="6">No sponsorships found.</td>
                </tr>
            `;
            return;
        }

        sponsorships.forEach(sponsor => {
            const row = document.createElement("tr");

            row.innerHTML = `
                <td>${sponsor.sponsor_name}</td>
                <td>${sponsor.event_name}</td>
                <td>${sponsor.category}</td>
                <td>₹${Number(sponsor.amount).toLocaleString("en-IN")}</td>
                <td>${sponsor.payment_status}</td>
                <td>${sponsor.phone}</td>
            `;

            tableBody.appendChild(row);
        });

    } catch (error) {
        console.error("Error loading sponsorships:", error);
        tableBody.innerHTML = `
            <tr>
                <td colspan="6">Unable to load sponsorships.</td>
            </tr>
        `;
    }
}

// ==========================================
// SPONSORSHIP - REVENUE SUMMARY
// ==========================================

async function loadSponsorshipRevenue() {

    try {
        const revenue = await apiRequest(API.sponsorshipRevenue);

        $("totalSponsorshipRevenue").textContent =
            `₹${Number(revenue.total_sponsorship_revenue).toLocaleString("en-IN")}`;

        $("pendingSponsorshipAmount").textContent =
            `₹${Number(revenue.total_pending_sponsorship).toLocaleString("en-IN")}`;

    } catch (error) {
        console.error("Error loading sponsorship revenue:", error);
    }
}

// ==========================================
// EXPENSE APPROVAL - LOAD EXPENSES
// ==========================================

async function loadExpenseApprovals() {

    const tableBody = $("expenseApprovalTableBody");

    if (!tableBody) return;

    try {
        const expenses = await apiRequest(API.expenses);

        tableBody.innerHTML = "";

        let pending = 0;
        let approved = 0;
        let rejected = 0;

        if (!expenses.length) {
            tableBody.innerHTML = `
                <tr>
                    <td colspan="7">No expenses found.</td>
                </tr>
            `;
        }

        expenses.forEach(expense => {

            const status = expense.approval_status || "Pending";

            if (status === "Pending") pending++;
            if (status === "Approved") approved++;
            if (status === "Rejected") rejected++;

            const row = document.createElement("tr");

            row.innerHTML = `
                <td>${expense.event_name}</td>
                <td>${expense.category}</td>
                <td>${expense.description}</td>
                <td>₹${Number(expense.amount).toLocaleString("en-IN")}</td>
                <td>${expense.expense_date}</td>
                <td>${status}</td>
                <td>
                    ${
                        status === "Pending"
                        ? `
                            <button type="button"
                                data-action="approve-expense"
                                data-id="${expense.id}">
                                Approve
                            </button>

                            <button type="button"
                                data-action="reject-expense"
                                data-id="${expense.id}">
                                Reject
                            </button>
                        `
                        : status
                    }
                </td>
            `;

            tableBody.appendChild(row);
        });

        $("pendingExpenseCount").textContent = pending;
        $("approvedExpenseCount").textContent = approved;
        $("rejectedExpenseCount").textContent = rejected;

    } catch (error) {
        console.error("Error loading expense approvals:", error);

        tableBody.innerHTML = `
            <tr>
                <td colspan="7">Unable to load expenses.</td>
            </tr>
        `;
    }
}

// ==========================================
// EXPENSE APPROVAL - UPDATE STATUS
// ==========================================

async function updateExpenseApproval(expenseId, status) {

    const confirmAction = confirm(
        `Are you sure you want to ${status.toLowerCase()} this expense?`
    );

    if (!confirmAction) return;

    try {
        const response = await apiRequest(
            API.expenseApproval(expenseId),
            {
                method: "PUT",
                headers: {
                    "Content-Type": "application/json"
                },
                body: JSON.stringify({
                    approval_status: status
                })
            }
        );

        alert(response.message || `Expense ${status.toLowerCase()} successfully!`);

        await loadExpenseApprovals();

    } catch (error) {
        console.error("Expense approval error:", error);
        alert(error.message || "Unable to update expense approval.");
    }
}

let monthlyEventsChart = null;

function renderMonthlyEventsChart() {
    const canvas = document.getElementById("monthlyEventsChart");

    if (!canvas) return;

    // Count events month by month
    const monthlyCounts = Array(12).fill(0);

    events.forEach(event => {
        const rawDate = event.date || event.event_date;

        if (!rawDate) return;

        const eventDate = new Date(rawDate);

        if (isNaN(eventDate.getTime())) return;

        // Show events from the current year
        if (eventDate.getFullYear() === new Date().getFullYear()) {
            monthlyCounts[eventDate.getMonth()]++;
        }
    });

    if (monthlyEventsChart) {
        monthlyEventsChart.destroy();
    }

    monthlyEventsChart = new Chart(canvas, {
        type: "bar",
        data: {
            labels: [
                "Jan", "Feb", "Mar", "Apr",
                "May", "Jun", "Jul", "Aug",
                "Sep", "Oct", "Nov", "Dec"
            ],
            datasets: [{
                label: "Number of Events",
                data: monthlyCounts,
                backgroundColor: "#6C63FF",
                borderRadius: 6
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            scales: {
                y: {
                    beginAtZero: true,
                    ticks: {
                        precision: 0
                    }
                }
            }
        }
    });
}

let eventStatusChart = null;

function renderEventStatusChart() {
    const canvas = document.getElementById("eventStatusChart");

    if (!canvas) return;

    const statuses = ["Planned", "Active", "Completed", "Cancelled"];

    const statusCounts = statuses.map(status =>
        events.filter(event =>
            String(event.status || "").toLowerCase() === status.toLowerCase()
        ).length
    );

    if (eventStatusChart) {
        eventStatusChart.destroy();
    }

    eventStatusChart = new Chart(canvas, {
        type: "doughnut",
        data: {
            labels: statuses,
            datasets: [{
                data: statusCounts,
                backgroundColor: [
                    "#6C63FF",
                    "#36A2EB",
                    "#2ECC71",
                    "#FF6384"
                ],
                borderWidth: 2
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
                legend: {
                    position: "bottom"
                }
            }
        }
    });
}

let budgetAnalyticsChart = null;

async function renderBudgetAnalyticsChart() {
    const canvas = document.getElementById("budgetAnalyticsChart");
    if (!canvas) return;

    try {
        const allExpenses = normalizeList(
            await apiRequest(API.expenses)
        );

        const totalBudget = events.reduce(
            (sum, event) => sum + Number(event.budget || 0), 0
        );

        const totalExpenses = allExpenses.reduce(
            (sum, expense) => sum + Number(expense.amount || 0), 0
        );

        const remainingBudget = Math.max(
            totalBudget - totalExpenses, 0
        );

        if (budgetAnalyticsChart) {
            budgetAnalyticsChart.destroy();
        }

        budgetAnalyticsChart = new Chart(canvas, {
            type: "doughnut",
            data: {
                labels: ["Expenses", "Remaining Budget"],
                datasets: [{
                    data: [totalExpenses, remainingBudget],
                    backgroundColor: ["#FF6384", "#36A2EB"],
                    borderWidth: 2
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: {
                    legend: {
                        position: "bottom"
                    },
                    tooltip: {
                        callbacks: {
                            label: function(context) {
                                return context.label + ": ₹" +
                                    Number(context.raw).toLocaleString("en-IN");
                            }
                        }
                    }
                }
            }
        });

    } catch (error) {
        console.error("Budget analytics error:", error);
    }
}

let attendeeAnalyticsChart = null;

async function renderAttendeeAnalyticsChart() {
    const canvas = document.getElementById("attendeeAnalyticsChart");

    if (!canvas) return;

    try {
        const attendeeData = await apiRequest(API.attendees);
        const attendeeList = normalizeList(attendeeData);

        const categories = [
            "VIP",
            "Guest",
            "Speaker",
            "Sponsor",
            "Volunteer"
        ];

        const categoryCounts = categories.map(category =>
            attendeeList.filter(attendee =>
                String(getValue(attendee, "category", "attendee_category"))
                    .toLowerCase() === category.toLowerCase()
            ).length
        );

        if (attendeeAnalyticsChart) {
            attendeeAnalyticsChart.destroy();
        }

        attendeeAnalyticsChart = new Chart(canvas, {
            type: "doughnut",
            data: {
                labels: categories,
                datasets: [{
                    data: categoryCounts,
                    backgroundColor: [
                        "#6C63FF",
                        "#36A2EB",
                        "#2ECC71",
                        "#FF6384",
                        "#FFCE56"
                    ],
                    borderWidth: 2
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: {
                    legend: {
                        position: "bottom"
                    }
                }
            }
        });

        console.log("Attendee analytics loaded:", attendeeList.length);

    } catch (error) {
        console.error("Attendee analytics error:", error);
    }
}
function populateReportEventDropdown() {
    const dropdown = document.getElementById("reportEvent");

    if (!dropdown) return;

    const selectedValue = dropdown.value;

    dropdown.innerHTML = '<option value="all">All Events</option>';

    events.forEach(event => {
        const option = document.createElement("option");

        option.value = event.id;
        option.textContent = event.name || event.event_name || `Event ${event.id}`;

        dropdown.appendChild(option);
    });

    // Keep the previously selected event if it still exists
    if (
        selectedValue !== "all" &&
        events.some(event => String(event.id) === selectedValue)
    ) {
        dropdown.value = selectedValue;
    }

}

function generateEventPerformanceReport() {
    const selectedEvent = document.getElementById("reportEvent").value;
    const startDate = document.getElementById("reportStartDate").value;
    const endDate = document.getElementById("reportEndDate").value;
    const table = document.getElementById("reportTable");

    if (startDate && endDate && startDate > endDate) {
        alert("Start date cannot be after end date.");
        return;
    }
    console.log("Selected Event:", selectedEvent);
console.log("Start Date:", startDate);
console.log("End Date:", endDate);
console.log("First Event:", events[0]);
console.log("All Event IDs:", events.map(event => event.id));



    let filteredEvents = events.filter(event => {
        const eventId = String(event.id);
        const eventDate = String(getValue(event, "date", "event_date")).slice(0, 10);

        if (selectedEvent !== "all" && eventId !== selectedEvent) {
            return false;
        }

        if (startDate && (!eventDate || eventDate < startDate)) {
            return false;
        }

        if (endDate && (!eventDate || eventDate > endDate)) {
            return false;
        }

        return true;
    });

    const headers = [
        "Event Name",
        "Date",
        "Status",
        "Expected Attendees",
        "Budget"
    ];

    table.innerHTML = "";

    const thead = document.createElement("thead");
    const headerRow = document.createElement("tr");

    headers.forEach(header => {
        const th = document.createElement("th");
        th.textContent = header;
        headerRow.appendChild(th);
    });

    thead.appendChild(headerRow);
    table.appendChild(thead);

    const tbody = document.createElement("tbody");

    if (filteredEvents.length === 0) {
        const row = document.createElement("tr");
        const cell = document.createElement("td");

        cell.colSpan = headers.length;
        cell.textContent = "No events found for the selected filters.";

        row.appendChild(cell);
        tbody.appendChild(row);
    } else {
        filteredEvents.forEach(event => {
            const row = document.createElement("tr");

            const values = [
                getValue(event, "name", "event_name"),
                getValue(event, "date", "event_date"),
                getValue(event, "status"),
                getValue(event, "expected_attendees"),
                "₹" + Number(getValue(event, "budget") || 0).toLocaleString("en-IN")
            ];

            values.forEach(value => {
                const cell = document.createElement("td");
                cell.textContent = value;
                row.appendChild(cell);
            });

            tbody.appendChild(row);
        });
    }

    table.appendChild(tbody);

    console.log("Event performance report generated:", filteredEvents.length);
}
document.getElementById("generateReportBtn")
    ?.addEventListener("click", () => {
        const reportType = document.getElementById("reportType").value;

        if (reportType === "performance") {
            generateEventPerformanceReport();
        }
        else if (reportType === "attendees") {
            generateAttendeeRegistrationReport();
        }
        else if (reportType === "budget") {
            generateEventBudgetReport();
        }
        else if (reportType === "vendors") {
    generateVendorPerformanceReport();
}
        else {
            alert("This report type will be available in the next steps.");
        }
    });

async function generateAttendeeRegistrationReport() {
    const selectedEvent = document.getElementById("reportEvent").value;
    const startDate = document.getElementById("reportStartDate").value;
    const endDate = document.getElementById("reportEndDate").value;
    const table = document.getElementById("reportTable");

    try {
        const response = await apiRequest(API.attendees);
        const attendees = normalizeList(response);

        const filteredAttendees = attendees.filter(attendee => {
            const eventId = String(
                getValue(attendee, "event", "event_id")
            );

            const registrationDate = String(
                getValue(attendee, "created_at", "registration_date", "registered_at")
            ).slice(0, 10);

            if (
                selectedEvent !== "all" &&
                eventId !== selectedEvent
            ) return false;

            if (startDate && (!registrationDate || registrationDate < startDate)) {
                return false;
            }

            if (endDate && (!registrationDate || registrationDate > endDate)) {
                return false;
            }

            return true;
        });

        const headers = [
            "Attendee Name",
            "Email",
            "Phone",
            "Event",
            "Category"
        ];

        table.innerHTML = "";

        const thead = document.createElement("thead");
        const headerRow = document.createElement("tr");

        headers.forEach(header => {
            const th = document.createElement("th");
            th.textContent = header;
            headerRow.appendChild(th);
        });

        thead.appendChild(headerRow);
        table.appendChild(thead);

        const tbody = document.createElement("tbody");

        filteredAttendees.forEach(attendee => {
            const row = document.createElement("tr");

            const values = [
                getValue(attendee, "full_name", "name"),
                getValue(attendee, "email"),
                getValue(attendee, "phone"),
                getValue(attendee, "event_name", "event"),
                getValue(attendee, "category", "attendee_category")
            ];

            values.forEach(value => {
                const cell = document.createElement("td");
                cell.textContent = value;
                row.appendChild(cell);
            });

            tbody.appendChild(row);
        });

        if (filteredAttendees.length === 0) {
            const row = document.createElement("tr");
            const cell = document.createElement("td");
            cell.colSpan = headers.length;
            cell.textContent = "No attendees found for the selected filters.";
            row.appendChild(cell);
            tbody.appendChild(row);
        }

        table.appendChild(tbody);

        console.log("Attendee report generated:", filteredAttendees.length);

    } catch (error) {
        console.error("Attendee report error:", error);
        alert("Could not generate attendee report.");
    }

}

async function generateEventBudgetReport() {
    const selectedEvent = document.getElementById("reportEvent").value;
    const startDate = document.getElementById("reportStartDate").value;
    const endDate = document.getElementById("reportEndDate").value;
    const table = document.getElementById("reportTable");

    if (startDate && endDate && startDate > endDate) {
        alert("Start date cannot be after end date.");
        return;
    }

    try {
        const response = await apiRequest(API.expenses);
        const expenses = normalizeList(response);

        const filteredEvents = events.filter(event =>
            selectedEvent === "all" ||
            String(event.id) === selectedEvent
        );

        const headers = [
            "Event Name",
            "Total Budget",
            "Total Expenses",
            "Remaining Budget",
            "Utilization (%)"
        ];

        table.innerHTML = "";

        const thead = document.createElement("thead");
        const headerRow = document.createElement("tr");

        headers.forEach(header => {
            const th = document.createElement("th");
            th.textContent = header;
            headerRow.appendChild(th);
        });

        thead.appendChild(headerRow);
        table.appendChild(thead);

        const tbody = document.createElement("tbody");

        filteredEvents.forEach(event => {
            const eventExpenses = expenses.filter(expense => {
                if (String(expense.event_id) !== String(event.id)) {
                    return false;
                }

                const expenseDate = String(expense.expense_date || "").slice(0, 10);

                if (startDate && (!expenseDate || expenseDate < startDate)) {
                    return false;
                }

                if (endDate && (!expenseDate || expenseDate > endDate)) {
                    return false;
                }

                return true;
            });

            const budget = Number(event.budget || 0);

            const totalExpenses = eventExpenses.reduce(
                (sum, expense) => sum + Number(expense.amount || 0),
                0
            );

            const remainingBudget = budget - totalExpenses;

            const utilization = budget > 0
                ? (totalExpenses / budget) * 100
                : 0;

            const values = [
                event.name || event.event_name,
                "₹" + budget.toLocaleString("en-IN"),
                "₹" + totalExpenses.toLocaleString("en-IN"),
                "₹" + remainingBudget.toLocaleString("en-IN"),
                utilization.toFixed(2) + "%"
            ];

            const row = document.createElement("tr");

            values.forEach(value => {
                const cell = document.createElement("td");
                cell.textContent = value;
                row.appendChild(cell);
            });

            tbody.appendChild(row);
        });

        if (filteredEvents.length === 0) {
            const row = document.createElement("tr");
            const cell = document.createElement("td");
            cell.colSpan = headers.length;
            cell.textContent = "No events found.";
            row.appendChild(cell);
            tbody.appendChild(row);
        }

        table.appendChild(tbody);

        console.log("Budget report generated:", filteredEvents.length);

    } catch (error) {
        console.error("Budget report error:", error);
        alert("Could not generate budget report.");
    }
}
async function generateVendorPerformanceReport() {
    const table = document.getElementById("reportTable");

    try {
        const response = await apiRequest(API.vendors);
        const vendors = normalizeList(response);

        const headers = [
            "Company Name",
            "Contact Person",
            "Service Type",
            "Email",
            "Phone",
            "Approval Status",
            "Contract Status"
        ];

        table.innerHTML = "";

        const thead = document.createElement("thead");
        const headerRow = document.createElement("tr");

        headers.forEach(header => {
            const th = document.createElement("th");
            th.textContent = header;
            headerRow.appendChild(th);
        });

        thead.appendChild(headerRow);
        table.appendChild(thead);

        const tbody = document.createElement("tbody");

        vendors.forEach(vendor => {
            const values = [
                vendor.company_name,
                vendor.contact_person,
                vendor.service_type,
                vendor.email,
                vendor.phone,
                vendor.approval_status,
                vendor.contract_status
            ];

            const row = document.createElement("tr");

            values.forEach(value => {
                const cell = document.createElement("td");
                cell.textContent = value || "-";
                row.appendChild(cell);
            });

            tbody.appendChild(row);
        });

        if (vendors.length === 0) {
            const row = document.createElement("tr");
            const cell = document.createElement("td");

            cell.colSpan = headers.length;
            cell.textContent = "No vendors found.";

            row.appendChild(cell);
            tbody.appendChild(row);
        }

        table.appendChild(tbody);

        console.log("Vendor report generated:", vendors.length);

    } catch (error) {
        console.error("Vendor report error:", error);
        alert("Could not generate vendor report.");
    }
}
function exportReportCSV() {

const table = document.getElementById("reportTable");

    if (!table || !table.querySelector("tbody tr")) {
        alert("Please generate a report first.");
        return;
    }

    const rows = Array.from(table.querySelectorAll("tr"));

    const csvContent = rows.map(row => {
        const cells = Array.from(row.querySelectorAll("th, td"));

        return cells.map(cell => {
            const value = cell.innerText.replace(/"/g, '""');
            return `"${value}"`;
        }).join(",");
    }).join("\n");

    const blob = new Blob(
        ["\uFEFF" + csvContent],
        { type: "text/csv;charset=utf-8;" }
    );

    const url = URL.createObjectURL(blob);

    const link = document.createElement("a");
    link.href = url;
    link.download = "EventSphere_Report.csv";

    document.body.appendChild(link);
    link.click();

    document.body.removeChild(link);
    URL.revokeObjectURL(url);

    console.log("CSV report downloaded successfully.");
}
document.getElementById("exportCSVBtn")
    ?.addEventListener("click", exportReportCSV);
    function exportReportPDF() {
    const table = document.getElementById("reportTable");

    if (!table || !table.querySelector("tbody tr")) {
        alert("Please generate a report first.");
        return;
    }

    const { jsPDF } = window.jspdf;
    const pdf = new jsPDF("landscape");

    const reportType = document.getElementById("reportType");
    const reportName = reportType.options[reportType.selectedIndex].text;

    pdf.setFontSize(18);
    pdf.text("EventSphere Report", 14, 18);

    pdf.setFontSize(12);
    pdf.text("Report Type: " + reportName, 14, 28);

    pdf.setFontSize(9);

    const rows = Array.from(table.querySelectorAll("tr"));

    let y = 40;

    rows.forEach(row => {
        const cells = Array.from(row.querySelectorAll("th, td"));

        const values = cells.map(cell => cell.innerText);

        const text = values.join(" | ");

        const lines = pdf.splitTextToSize(text, 265);

        if (y + lines.length * 6 > 190) {
            pdf.addPage();
            y = 20;
        }

        pdf.text(lines, 14, y);

        y += lines.length * 6 + 3;
    });

    pdf.save("EventSphere_Report.pdf");

    console.log("PDF report downloaded successfully.");
}
document.getElementById("exportPDFBtn")
    ?.addEventListener("click", exportReportPDF);

// ==========================================
// RESOURCE OPTIMIZATION DASHBOARD
// ==========================================

async function loadResourceOptimization() {
    const resourceTable = document.getElementById("optimizationResourceTable");
    const venueTable = document.getElementById("optimizationVenueTable");

    if (!resourceTable || !venueTable) return;

    resourceTable.innerHTML =
        '<tr><td colspan="7">Loading resources...</td></tr>';

    venueTable.innerHTML =
        '<tr><td colspan="5">Loading venues...</td></tr>';

    try {
        const [resourceResponse, venueResponse, eventResponse] =
            await Promise.all([
                apiRequest(API.resources),
                apiRequest(API.venues),
                apiRequest(API.events)
            ]);

        const resources = normalizeList(resourceResponse);
        const venues = normalizeList(venueResponse);
        const allEvents = normalizeList(eventResponse);

        // Calculate resource utilization
        let dataErrors = 0;

        resourceTable.innerHTML = resources.map(resource => {
            const total = Number(resource.total_quantity);
            const available = Number(resource.available_quantity);

            const valid =
                Number.isFinite(total) &&
                Number.isFinite(available) &&
                total > 0 &&
                available >= 0 &&
                available <= total;

            if (!valid) {
                dataErrors++;

                return `
                    <tr>
                        <td>${resource.name}</td>
                        <td>${resource.category}</td>
                        <td>${total}</td>
                        <td>${available}</td>
                        <td>—</td>
                        <td>Invalid</td>
                        <td>Data Error</td>
                    </tr>
                `;
            }

            const used = total - available;
            const utilization = (used / total) * 100;

            const status = used === 0 ? "Unused" : "In Use";

            return `
                <tr>
                    <td>${resource.name}</td>
                    <td>${resource.category}</td>
                    <td>${total}</td>
                    <td>${available}</td>
                    <td>${used}</td>
                    <td>${utilization.toFixed(2)}%</td>
                    <td>${status}</td>
                </tr>
            `;
        }).join("");

        // Calculate venue availability
        venueTable.innerHTML = venues.map(venue => {
            const assignedEvents = allEvents.filter(event =>
                Number(event.venue_id) === Number(venue.id) &&
                !["Cancelled", "Completed"].includes(event.status)
            );

            const availability =
                String(venue.availability).toLowerCase() === "available"
                    ? "Available"
                    : venue.availability;

            return `
                <tr>
                    <td>${venue.name}</td>
                    <td>${venue.location}</td>
                    <td>${venue.capacity}</td>
                    <td>${assignedEvents.length}</td>
                    <td>${availability}</td>
                </tr>
            `;
        }).join("");

        // Update dashboard statistics
        document.getElementById("optimizationTotalVenues").textContent =
            venues.length;

        document.getElementById("optimizationAvailableVenues").textContent =
            venues.filter(venue =>
                String(venue.availability).toLowerCase() === "available"
            ).length;

        document.getElementById("optimizationTotalResources").textContent =
            resources.length;

        document.getElementById("optimizationDataErrors").textContent =
            dataErrors;

        console.log("Resource Optimization Dashboard loaded successfully!");
        console.log("Resources analyzed:", resources.length);
        console.log("Venues analyzed:", venues.length);
        console.log("Data errors:", dataErrors);

    } catch (error) {
        console.error("Resource optimization error:", error);

        resourceTable.innerHTML =
            '<tr><td colspan="7">Unable to load resource analysis.</td></tr>';

        venueTable.innerHTML =
            '<tr><td colspan="5">Unable to load venue analysis.</td></tr>';
    }
}

// Load dashboard when page is ready
document.addEventListener("DOMContentLoaded", () => {
    const loginScreen = document.getElementById("loginScreen");
    const dashboardApp = document.getElementById("dashboardApp");

    if (loginScreen) loginScreen.hidden = false;
    if (dashboardApp) dashboardApp.hidden = true;
});
// ==========================================
// RESOURCE RECOMMENDATION ALGORITHM
// ==========================================

let optimizationResources = [];
let optimizationVenues = [];
let optimizationEvents = [];
let optimizationChartInstance = null;

// Safely display database text in HTML
function escapeOptimizationHTML(value) {
    return String(value ?? "").replace(/[&<>"']/g, char => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;"
    })[char]);
}

// Load data for recommendations
async function initializeResourceRecommendations() {
    try {
        const [resourceResponse, venueResponse, eventResponse] =
            await Promise.all([
                apiRequest(API.resources),
                apiRequest(API.venues),
                apiRequest(API.events)
            ]);

        optimizationResources = normalizeList(resourceResponse);
        optimizationVenues = normalizeList(venueResponse);
        optimizationEvents = normalizeList(eventResponse);

        const eventSelect =
            document.getElementById("optimizationEventSelect");

        if (!eventSelect) return;

        eventSelect.innerHTML = '<option value="">Select an event</option>';

        optimizationEvents.forEach(event => {
            const option = document.createElement("option");
            option.value = event.id;
            option.textContent =
                `${event.name} - ${event.date} (${event.expected_attendees} attendees)`;

            eventSelect.appendChild(option);
        });

        eventSelect.addEventListener("change", renderOptimizationRequirements);

        document.getElementById("getResourceRecommendations")
            ?.addEventListener("click", generateResourceRecommendations);

        renderResourceUtilizationChart();

        console.log("Resource recommendation data loaded.");

    } catch (error) {
        console.error("Recommendation initialization error:", error);
    }
}

// Show equipment requirement inputs for selected event
function renderOptimizationRequirements() {
    const eventId =
        document.getElementById("optimizationEventSelect").value;

    const event = optimizationEvents.find(item =>
        String(item.id) === String(eventId)
    );

    const container =
        document.getElementById("optimizationRequirements");

    if (!event || !container) {
        container.innerHTML = "";
        return;
    }

    const attendees = Number(event.expected_attendees) || 0;

    container.innerHTML = `
        <p><strong>Expected attendees:</strong> ${attendees}</p>
        <h4>Required Equipment Quantities</h4>

        ${optimizationResources.map(resource => {
            const name = String(resource.name).toLowerCase();

            let defaultQuantity = 0;

            if (name.includes("chair")) {
                defaultQuantity = attendees;
            } else if (name.includes("table")) {
                defaultQuantity = Math.ceil(attendees / 4);
            } else if (
                name.includes("projector") ||
                name.includes("light")
            ) {
                defaultQuantity = 1;
            }

            return `
                <div class="field">
                    <label for="requiredResource${resource.id}">
                        ${escapeOptimizationHTML(resource.name)}
                        (ID: ${resource.id})
                    </label>

                    <input
                        type="number"
                        id="requiredResource${resource.id}"
                        class="optimization-resource-quantity"
                        data-resource-id="${resource.id}"
                        min="0"
                        step="1"
                        value="${defaultQuantity}"
                    >
                </div>
            `;
        }).join("")}
    `;
}

// Check whether two event times overlap
function optimizationTimesOverlap(first, second) {
    if (
        !first.start_time ||
        !first.end_time ||
        !second.start_time ||
        !second.end_time
    ) {
        // Missing times: cannot safely confirm availability
        return true;
    }

    return (
        first.start_time < second.end_time &&
        second.start_time < first.end_time
    );
}

// Generate venue and equipment recommendations
function generateResourceRecommendations() {
    const eventId =
        document.getElementById("optimizationEventSelect").value;

    const event = optimizationEvents.find(item =>
        String(item.id) === String(eventId)
    );

    const resultContainer =
        document.getElementById("resourceRecommendationResults");

    if (!event) {
        resultContainer.innerHTML = "<p>Please select an event first.</p>";
        return;
    }

    const attendees = Number(event.expected_attendees) || 0;

    // Read equipment requirements
    const requirements = Array.from(
        document.querySelectorAll(".optimization-resource-quantity")
    ).map(input => ({
        resourceId: Number(input.dataset.resourceId),
        required: Number(input.value)
    }));

    if (requirements.some(item =>
        !Number.isInteger(item.required) || item.required < 0
    )) {
        resultContainer.innerHTML =
            "<p>Please enter valid non-negative whole quantities.</p>";
        return;
    }

    // Check equipment availability
    const resourceResults = requirements.map(requirement => {
        const resource = optimizationResources.find(item =>
            Number(item.id) === requirement.resourceId
        );

        const total = Number(resource.total_quantity);
        const available = Number(resource.available_quantity);

        const valid =
            Number.isFinite(total) &&
            Number.isFinite(available) &&
            total > 0 &&
            available >= 0 &&
            available <= total;

        const statusUnavailable =
            String(resource.availability).toLowerCase() === "unavailable";

        const usableQuantity = statusUnavailable ? 0 : available;

        return {
            name: resource.name,
            required: requirement.required,
            available: valid ? usableQuantity : null,
            sufficient:
                valid && usableQuantity >= requirement.required,
            valid
        };
    });

    // Find suitable venues
    const venueResults = optimizationVenues.map(venue => {
        const assignedEvents = optimizationEvents.filter(other =>
            Number(other.id) !== Number(event.id) &&
            Number(other.venue_id) === Number(venue.id) &&
            other.date === event.date &&
            !["Cancelled", "Completed"].includes(other.status)
        );

        const bookingConflict = assignedEvents.some(other =>
            optimizationTimesOverlap(event, other)
        );

        const statusAvailable =
            String(venue.availability).toLowerCase() === "available";

        const capacitySuitable =
            Number(venue.capacity) >= attendees;

        const suitable =
            statusAvailable &&
            capacitySuitable &&
            !bookingConflict;

        return {
            venue,
            suitable,
            bookingConflict,
            capacitySuitable,
            statusAvailable
        };
    });

    // Rank suitable venues by lowest cost
    const recommendedVenues = venueResults
        .filter(item => item.suitable)
        .sort((a, b) =>
            Number(a.venue.cost_per_day) -
            Number(b.venue.cost_per_day)
        );

    const equipmentReady = resourceResults.every(item =>
        item.sufficient
    );

    resultContainer.innerHTML = `
        <h3>Recommendations for ${escapeOptimizationHTML(event.name)}</h3>

        <p><strong>Date:</strong> ${escapeOptimizationHTML(event.date)}</p>
        <p><strong>Expected attendees:</strong> ${attendees}</p>

        <h4>Recommended Venues</h4>

        ${recommendedVenues.length
            ? recommendedVenues.map(item => `
                <div class="resource-stat-card available">
                    <p><strong>${escapeOptimizationHTML(item.venue.name)}</strong></p>
                    <p>Capacity: ${item.venue.capacity}</p>
                    <p>Cost per day: ₹${item.venue.cost_per_day}</p>
                    <p>Suitable and no booking conflict detected.</p>
                </div>
            `).join("")
            : "<p>No suitable venue found for this event date and time.</p>"
        }

        <h4>Equipment Availability</h4>

        <div class="table-container">
            <table>
                <thead>
                    <tr>
                        <th>Resource</th>
                        <th>Required</th>
                        <th>Available</th>
                        <th>Recommendation</th>
                    </tr>
                </thead>
                <tbody>
                    ${resourceResults.map(item => `
                        <tr>
                            <td>${escapeOptimizationHTML(item.name)}</td>
                            <td>${item.required}</td>
                            <td>${item.valid ? item.available : "Invalid data"}</td>
                            <td>
                                ${!item.valid
                                    ? "Check inventory data"
                                    : item.sufficient
                                        ? "Sufficient"
                                        : "Insufficient quantity"
                                }
                            </td>
                        </tr>
                    `).join("")}
                </tbody>
            </table>
        </div>

        <p><strong>Equipment result:</strong>
            ${equipmentReady
                ? "All requested equipment quantities are available."
                : "Some equipment requirements need attention."
            }
        </p>
    `;

    console.log("Resource recommendations generated:", {
        event: event.name,
        recommendedVenues: recommendedVenues.length,
        equipmentReady
    });
}

// Display resource utilization chart
function renderResourceUtilizationChart() {
    const canvas =
        document.getElementById("resourceUtilizationChart");

    if (!canvas || typeof Chart === "undefined") {
        console.warn("Resource utilization chart is not available.");
        return;
    }

    const validResources = optimizationResources.filter(resource => {
        const total = Number(resource.total_quantity);
        const available = Number(resource.available_quantity);

        return total > 0 && available >= 0 && available <= total;
    });

    const labels = validResources.map(resource =>
        `${resource.name} (ID ${resource.id})`
    );

    const percentages = validResources.map(resource => {
        const total = Number(resource.total_quantity);
        const available = Number(resource.available_quantity);

        return Number(((total - available) / total * 100).toFixed(2));
    });

    if (optimizationChartInstance) {
        optimizationChartInstance.destroy();
    }

    optimizationChartInstance = new Chart(canvas, {
        type: "pie",
        data: {
            labels,
            datasets: [{
                label: "Utilization (%)",
                data: percentages
            }]
        },
        options: {
    responsive: true,
    maintainAspectRatio: true,
    plugins: {
        legend: {
            position: "bottom"
        },
        title: {
            display: true,
            text: "Resource Utilization Distribution"
        },
        tooltip: {
            callbacks: {
                label: function(context) {
                    return context.label + ": " +
                        context.parsed + "% utilization";
                }
            }
        }
    }
}
});
}
    

// Load and display operational forecasts
async function loadOperationalForecast() {
    const button = document.getElementById("loadForecastBtn");
    const container = document.getElementById("forecastingResults");

    if (!container) return;

    button.disabled = true;
    button.textContent = "Loading...";
    container.innerHTML = "<p>Generating forecasts...</p>";

    try {
        const response = await fetch(API.operationalForecast);
        const data = await response.json();

        if (!response.ok || !data.success) {
            throw new Error(data.message || "Unable to load forecasts.");
        }

        if (!data.forecasts || data.forecasts.length === 0) {
            container.innerHTML =
                "<p>No upcoming events available for forecasting.</p>";
            return;
        }
        // Render interactive attendance and equipment charts
renderOperationalForecastCharts(data.forecasts);

       
container.innerHTML = data.forecasts.map(event => `
    <div class="forecast-event-card">

        <div class="forecast-event-header">
            <div>
                <h3>${escapeOptimizationHTML(event.event_name)}</h3>
                <p class="forecast-event-date">
                    Event Date: ${escapeOptimizationHTML(event.event_date)}
                </p>
            </div>
            <span class="forecast-upcoming-tag">Upcoming Event</span>
        </div>

        <div class="forecast-metrics">

            <div class="forecast-metric">
                <span>Expected Attendees</span>
                <strong>${Number(event.expected_attendees) || 0}</strong>
            </div>

            <div class="forecast-metric">
                <span>Predicted Attendance</span>
                <strong>${Number(event.predicted_attendance) || 0}</strong>
            </div>

        </div>

        <div class="forecast-details-grid">

            <div class="forecast-detail-panel">
                <h4>Recommended Venues</h4>

                <div class="forecast-venue-list">
                    ${(event.recommended_venues || []).length
                        ? event.recommended_venues.map(venue => `
                            <div class="forecast-venue-item">
                                <span>${escapeOptimizationHTML(venue.venue_name)}</span>
                                <strong>Capacity: ${venue.capacity}</strong>
                            </div>
                        `).join("")
                        : "<p>No suitable venues found.</p>"
                    }
                </div>
            </div>

            <div class="forecast-detail-panel">
                <h4>Equipment Requirements</h4>

                <div class="table-container">
                    <table>
                        <thead>
                            <tr>
                                <th>Equipment</th>
                                <th>Required</th>
                                <th>Available</th>
                                <th>Status</th>
                            </tr>
                        </thead>

                        <tbody>
                            ${(event.equipment_requirements || []).map(item => `
                                <tr>
                                    <td>${escapeOptimizationHTML(item.resource_name)}</td>
                                    <td>${item.required_quantity}</td>
                                    <td>${item.valid_inventory
                                        ? item.available_quantity
                                        : "Invalid"}
                                    </td>
                                    <td>
                                        <span class="forecast-status ${
                                            !item.valid_inventory
                                                ? "status-invalid"
                                                : item.sufficient
                                                    ? "status-sufficient"
                                                    : "status-insufficient"
                                        }">
                                            ${!item.valid_inventory
                                                ? "Check Inventory"
                                                : item.sufficient
                                                    ? "Sufficient"
                                                    : "Insufficient"}
                                        </span>
                                    </td>
                                </tr>
                            `).join("")}
                        </tbody>
                    </table>
                </div>
            </div>

        </div>

        <div class="forecast-data-note">
            ${escapeOptimizationHTML(event.message)}
        </div>

    </div>
`).join("");

    } catch (error) {
        console.error("Forecasting error:", error);

        container.innerHTML =
            `<p>Unable to generate forecasts: ${
                escapeOptimizationHTML(error.message)
            }</p>`;

    } finally {
        button.disabled = false;
        button.textContent = "Generate Forecast";
    }
}

// Connect the Generate Forecast button
function bindOperationalForecastButton() {
    const button = document.getElementById("loadForecastBtn");

    if (!button || button.dataset.forecastBound === "true") return;

    button.dataset.forecastBound = "true";

    button.addEventListener("click", loadOperationalForecast);
}

if (document.readyState === "loading") {
    document.addEventListener(
        "DOMContentLoaded",
        bindOperationalForecastButton
    );
} else {
    bindOperationalForecastButton();
}


// ========================================
// OPERATIONAL FORECASTING CHARTS
// ========================================

let operationalAttendanceChart = null;
let operationalEquipmentChart = null;

function renderOperationalForecastCharts(forecasts) {

    const chartSection = document.getElementById("forecastCharts");

    if (!chartSection) return;

    if (typeof Chart === "undefined") {
        console.error("Chart.js is not loaded.");
        return;
    }

    chartSection.hidden = false;

    // Destroy previous charts before creating new ones
    if (operationalAttendanceChart) {
        operationalAttendanceChart.destroy();
    }

    if (operationalEquipmentChart) {
        operationalEquipmentChart.destroy();
    }

    // ------------------------------------
    // 1. ATTENDANCE BAR CHART
    // ------------------------------------

    const attendanceCanvas =
        document.getElementById("attendanceForecastChart");

    const eventNames = forecasts.map(event => event.event_name);

    const expectedAttendees = forecasts.map(event =>
        Number(event.expected_attendees) || 0
    );

    const predictedAttendance = forecasts.map(event =>
        Number(event.predicted_attendance) || 0
    );

    operationalAttendanceChart = new Chart(attendanceCanvas, {
        type: "bar",

        data: {
            labels: eventNames,

            datasets: [
                {
                    label: "Expected Attendees",
                    data: expectedAttendees,
                    backgroundColor: "#3B82F6",
                    borderRadius: 7
                },
                {
                    label: "Predicted Attendance",
                    data: predictedAttendance,
                    backgroundColor: "#8B5CF6",
                    borderRadius: 7
                }
            ]
        },

        options: {
            responsive: true,
            maintainAspectRatio: false,

            interaction: {
                mode: "index",
                intersect: false
            },

            plugins: {
                legend: {
                    display: true,
                    position: "top"
                },

                tooltip: {
                    enabled: true
                }
            },

            scales: {
                y: {
                    beginAtZero: true,
                    title: {
                        display: true,
                        text: "Number of Attendees"
                    }
                },

                x: {
                    title: {
                        display: true,
                        text: "Upcoming Events"
                    }
                }
            }
        }
    });

    // ------------------------------------
    // 2. EQUIPMENT DEMAND PIE CHART
    // ------------------------------------

    const equipmentTotals = new Map();

    forecasts.forEach(event => {

        (event.equipment_requirements || []).forEach(item => {

            const name = String(item.resource_name || "").trim();
            const quantity = Number(item.required_quantity) || 0;

            if (!name || quantity <= 0) return;

            const key = name.toLowerCase();

            if (equipmentTotals.has(key)) {
                equipmentTotals.get(key).quantity += quantity;
            } else {
                equipmentTotals.set(key, {
                    name: name,
                    quantity: quantity
                });
            }
        });
    });

    const equipmentLabels = [];
    const equipmentQuantities = [];

    equipmentTotals.forEach(item => {
        equipmentLabels.push(item.name);
        equipmentQuantities.push(item.quantity);
    });

    const equipmentCanvas =
        document.getElementById("equipmentDemandChart");

    operationalEquipmentChart = new Chart(equipmentCanvas, {
        type: "pie",

        data: {
            labels: equipmentLabels,

            datasets: [{
                data: equipmentQuantities,

                backgroundColor: [
                    "#3B82F6",
                    "#8B5CF6",
                    "#F59E0B",
                    "#10B981",
                    "#EC4899",
                    "#06B6D4"
                ],

                borderColor: "#ffffff",
                borderWidth: 3
            }]
        },

        options: {
            responsive: true,
            maintainAspectRatio: false,

            plugins: {
                legend: {
                    display: true,
                    position: "bottom"
                },

                tooltip: {
                    enabled: true,

                    callbacks: {
                        label: function(context) {
                            return context.label + ": " +
                                context.raw + " units";
                        }
                    }
                }
            }
        }
    });
}
document.getElementById("logoutBtn")?.addEventListener("click", async () => {
    try {
        const response = await fetch(`${API_BASE_URL}/logout/`, {
            method: "POST",
            credentials: "include"
        });

        const data = await response.json();

        if (data.success) {
            alert("Logged out successfully!");
            window.location.reload();
        } else {
            alert(data.message || "Logout failed.");
        }
    } catch (error) {
        console.error("Logout error:", error);
        alert("Unable to logout. Please try again.");
    }
});

// =====================================
// EVENTSPHERE LOGIN
// =====================================

document.getElementById("loginForm")?.addEventListener("submit", async function (event) {
    event.preventDefault();

    const username = document.getElementById("loginUsername").value.trim();
    const password = document.getElementById("loginPassword").value;
    const errorMessage = document.getElementById("loginError");
    const loginButton = document.getElementById("loginSubmitBtn");

    errorMessage.textContent = "";
    loginButton.disabled = true;
    loginButton.textContent = "Logging in...";

    try {
        const response = await fetch(`${API_BASE_URL}/login/`, {
            method: "POST",
            credentials: "include",
            headers: {
                "Content-Type": "application/json"
            },
            body: JSON.stringify({ username, password })
        });

        const data = await response.json();

        if (!response.ok || !data.success) {
            throw new Error(data.message || "Invalid username or password.");
        }

        document.getElementById("loginScreen").hidden = true;
        document.getElementById("dashboardApp").hidden = false;

        alert("Welcome to EventSphere!");

        // Load dashboard data after successful login
        loadResourceOptimization();
        initializeResourceRecommendations();

        loadSponsorshipEvents();
        loadSponsorships();
        loadSponsorshipRevenue();
        loadExpenseApprovals();

        loadVendors();

    } catch (error) {
        errorMessage.textContent = error.message;
    } finally {
        loginButton.disabled = false;
        loginButton.textContent = "Login";
    }
});

let testingPieChart = null;

function loadTestingPieChart() {
    const canvas = document.getElementById("testResultsChart");

    if (!canvas || typeof Chart === "undefined") return;

    if (testingPieChart) {
        testingPieChart.destroy();
    }

    testingPieChart = new Chart(canvas, {
        type: "pie",
        data: {
            labels: ["Areas Tested", "Follow-up Needed"],
            datasets: [{
                data: [7, 2],
                backgroundColor: ["#16a34a", "#f59e0b"]
            }]
        },
        options: {
            responsive: true,
            plugins: {
                legend: {
                    position: "bottom"
                }
            }
        }
    });
}

document.getElementById("sidebarNav")?.addEventListener("click", function(event) {
    if (event.target.closest('[data-section="testing-performance"]')) {
        setTimeout(() => {
    loadTestingPieChart();
    loadApiPerformanceChart();
}, 100);
    }
});

let apiPerformanceChart = null;

function loadApiPerformanceChart() {
    const canvas = document.getElementById("apiPerformanceChart");

    if (!canvas || typeof Chart === "undefined") return;

    if (apiPerformanceChart) {
        apiPerformanceChart.destroy();
    }

    apiPerformanceChart = new Chart(canvas, {
        type: "bar",
        data: {
            labels: ["Login API", "Get Events API", "Get Attendees API"],
            datasets: [{
                label: "Average Response Time (ms)",
                data: [1241, 3, null],
                backgroundColor: ["#2563eb", "#16a34a", "#f59e0b"]
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: true,
            scales: {
                y: {
                    beginAtZero: true,
                    title: {
                        display: true,
                        text: "Milliseconds"
                    }
                }
            },
            plugins: {
                legend: {
                    display: true
                }
            }
        }
    });
}

// Performance Overview Line Chart

let performanceOverviewChart = null;

function loadPerformanceOverviewChart() {
    const canvas = document.getElementById("performanceOverviewChart");

    if (!canvas || typeof Chart === "undefined") return;

    if (performanceOverviewChart) {
        performanceOverviewChart.destroy();
    }

    performanceOverviewChart = new Chart(canvas, {
        type: "line",

        data: {
            labels: ["Test 1", "Test 2", "Test 3"],

            datasets: [{
                label: "Response Time (ms)",
                data: [14.11, 50.85, 13.23],
                borderColor: "#7135d9",
                backgroundColor: "rgba(113, 53, 217, 0.12)",
                fill: true,
                tension: 0.4,
                pointRadius: 5
            }]
        },

        options: {
            responsive: true,
            maintainAspectRatio: false,

            scales: {
                y: {
                    beginAtZero: true,
                    title: {
                        display: true,
                        text: "Milliseconds"
                    }
                }
            },

            plugins: {
                legend: {
                    position: "top"
                }
            }
        }
    });
}

// Load chart when Testing & Performance is opened

document.getElementById("sidebarNav")?.addEventListener("click", function(event) {
    if (event.target.closest('[data-section="testing-performance"]')) {
        setTimeout(loadPerformanceOverviewChart, 100);
    }
});

async function loadNotificationHistory() {
    const tableBody = $("notificationHistoryBody");
    if (!tableBody) return;

    tableBody.innerHTML =
        '<tr><td colspan="5">Loading notifications...</td></tr>';

    try {
        const response = await apiRequest(API.notifications);
        
        $("totalNotificationsCount").textContent = response.total;
        $("sentNotificationsCount").textContent = response.sent;
        $("pendingNotificationsCount").textContent = response.pending;
        $("failedNotificationsCount").textContent = response.failed;

        const notifications = response.notifications || [];

        if (notifications.length === 0) {
            tableBody.innerHTML =
                '<tr><td colspan="5">No notifications found.</td></tr>';
            return;
        }

        tableBody.innerHTML = notifications.map(item => {
            const status = String(item.status || "").toLowerCase();

            return `
                <tr>
                    <td>${escapeHTML(item.recipient_email)}</td>
                    <td>${escapeHTML(item.event_name)}</td>
                    <td>${escapeHTML(item.notification_type)}</td>
                    <td>
                        <span class="notification-status ${escapeHTML(status)}">
                            ${escapeHTML(item.status)}
                        </span>
                    </td>
                    <td>${item.sent_at
                        ? escapeHTML(new Date(item.sent_at).toLocaleString())
                        : "—"}
                    </td>
                </tr>
            `;
        }).join("");

    } catch (error) {
        console.error("Could not load notifications:", error);
        tableBody.innerHTML =
            '<tr><td colspan="5">Unable to load notification history.</td></tr>';
    }
}

async function sendEventReminder() {
    const eventId = $("notificationEventSelect")?.value;
    const message = $("reminderActionMessage");
    const button = $("sendEventReminderBtn");

    if (!eventId) {
        showMessage("reminderActionMessage", "Please select an event first.");
        return;
    }

    button.disabled = true;
    message.textContent = "Sending reminders...";

    try {
        const response = await apiRequest(
            `${API.events}${encodeURIComponent(eventId)}/send-reminders/`,
            {
                method: "POST",
                body: JSON.stringify({})
            }
        );

        message.textContent =
            `Completed! Sent: ${response.sent}, Failed: ${response.failed}.`;

        await loadNotificationHistory();

    } catch (error) {
        console.error("Reminder sending failed:", error);
        message.textContent = `Could not send reminders: ${error.message}`;
    } finally {
        button.disabled = false;
    }
}



