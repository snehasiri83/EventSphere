
from django.conf import settings
from django.core.mail import send_mail
from django.template.loader import render_to_string
from django.utils import timezone
from .models import Notification



def send_notification_email(subject, template_name, context, recipient_email):

    if not recipient_email:
        return False

    # Create notification tracking record
    notification = Notification.objects.create(
        recipient_email=recipient_email,
        notification_type=context.get(
            "notification_type", "Registration"
        ),
        event=context.get("event"),
        attendee=context.get("attendee"),
        status="Pending"
    )

    try:
        message = render_to_string(template_name, context)

        send_mail(
            subject,
            message,
            settings.DEFAULT_FROM_EMAIL,
            [recipient_email],
            fail_silently=False
        )

        # Update successful delivery
        notification.status = "Sent"
        notification.sent_at = timezone.now()
        notification.save(
            update_fields=["status", "sent_at"]
        )

        return True

    except Exception as error:

        # Record delivery failure
        notification.status = "Failed"
        notification.error_message = str(error)
        notification.save(
            update_fields=["status", "error_message"]
        )

        raise


def send_attendee_registration_email(attendee):
    """
    Send registration confirmation to an attendee.
    """

    event = attendee.event
    venue = getattr(event, "venue", None)

    context = {
    "attendee_name": attendee.full_name,
    "event_name": event.name,
    "event_date": event.date,
    "start_time": event.start_time,
    "venue_name": venue.name if venue else "To be announced",

    # Notification tracking details
    "notification_type": "Registration",
    "event": event,
    "attendee": attendee,
}

    return send_notification_email(
        subject="Event Registration Confirmation - EventSphere",
        template_name="venues/emails/attendee_registration.txt",
        context=context,
        recipient_email=attendee.email,
    )


def send_event_reminder_email(attendee):
    """
    Send an upcoming event reminder to an attendee.
    """

    event = attendee.event
    venue = getattr(event, "venue", None)

    context = {
    "attendee_name": attendee.full_name,
    "event_name": event.name,
    "event_date": event.date,
    "start_time": event.start_time,
    "venue_name": venue.name if venue else "To be announced",

    # Notification tracking details
    "notification_type": "Event Reminder",
    "event": event,
    "attendee": attendee,
}
    return send_notification_email(
        subject="Upcoming Event Reminder - EventSphere",
        template_name="venues/emails/event_reminder.txt",
        context=context,
        recipient_email=attendee.email,
    )


def send_expense_approval_email(expense):
    """
    Notify the organizer when an expense is approved or rejected.
    """

    organizer_email = getattr(
        settings, "EVENT_ORGANIZER_EMAIL", ""
    )

    status = expense.approval_status

    if status not in ["Approved", "Rejected"]:
        return False

    context = {
    "event_name": expense.event.name,
    "category": expense.category,
    "description": expense.description,
    "amount": expense.amount,

    # Notification tracking details
    "notification_type": (
        "Expense Approved"
        if status == "Approved"
        else "Expense Rejected"
    ),
    "event": expense.event,
    "attendee": None,
}
    if status == "Approved":
        template = "venues/emails/expense_approved.txt"
        subject = "Expense Approved - EventSphere"
    else:
        template = "venues/emails/expense_rejected.txt"
        subject = "Expense Rejected - EventSphere"

    return send_notification_email(
        subject=subject,
        template_name=template,
        context=context,
        recipient_email=organizer_email,
    )
