

from django.urls import path
from . import views

urlpatterns = [
    # Events
    path("events/", views.event_list, name="event_list"),
    path("events/create/", views.event_create, name="event_create"),
    path("events/<int:event_id>/", views.event_detail, name="event_detail"),

    # Attendees
    path("attendees/", views.attendee_list, name="attendee_list"),
    path("attendees/register/", views.attendee_register, name="attendee_register"),
    path("attendees/<int:attendee_id>/", views.attendee_detail, name="attendee_detail"),

    # Tickets and Attendance
    path("tickets/verify/", views.verify_ticket, name="verify_ticket"),
    path("attendance/check-in/", views.attendance_check_in, name="attendance_check_in"),
    path("attendance/report/", views.attendance_report, name="attendance_report"),

    # Venues
    path("venues/", views.venue_list, name="venue_list"),
    path("venues/<int:venue_id>/", views.venue_detail, name="venue_detail"),

    # Resources
    path("resources/", views.resource_list, name="resource_list"),
    path("resources/<int:resource_id>/", views.resource_detail, name="resource_detail"),
    #vendor
    path("vendors/", views.vendor_list, name="vendor_list"),
    path(
    "vendor-assignments/",
    views.vendor_assignment_list,
    name="vendor_assignment_list"
),
path(
    "vendor-assignments/<int:assignment_id>/",
    views.vendor_assignment_detail,
    name="vendor_assignment_detail"
),

path("expenses/", views.expense_list, name="expense_list"),
path("operational-forecast/", views.operational_forecast, name="operational_forecast"),
path(
    "events/<int:event_id>/send-reminders/",
    views.send_event_reminders,
    name="send_event_reminders"
),

path(
    "expenses/<int:expense_id>/",
    views.expense_detail,
    name="expense_detail"
),
path(
    "notifications/",
    views.notification_list,
    name="notification_list"
),
path(
    "budget-summary/<int:event_id>/",
    views.budget_summary,
    name="budget_summary"
),
path("sponsorships/", views.sponsorship_list, name="sponsorship_list"),

path("sponsorship-revenue/", views.sponsorship_revenue, name="sponsorship_revenue"),

path("expenses/<int:expense_id>/approval/", views.expense_approval, name="expense_approval"),
path("login/", views.api_login, name="api_login"),
path("logout/", views.api_logout, name="api_logout"),
]

