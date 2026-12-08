from datetime import timedelta

from django.core.management.base import BaseCommand
from django.utils import timezone

from venues.models import Event, Attendee, Notification
from venues.notifications import send_event_reminder_email


class Command(BaseCommand):

    help = "Send reminder emails for events happening tomorrow."

    def handle(self, *args, **options):

        tomorrow = timezone.localdate() + timedelta(days=1)

        events = Event.objects.filter(date=tomorrow)

        sent_count = 0
        skipped_count = 0
        failed_count = 0

        self.stdout.write(
            f"Checking events scheduled for {tomorrow}..."
        )

        for event in events:

            attendees = Attendee.objects.filter(event=event)

            for attendee in attendees:

                # Prevent sending the same reminder twice
                already_sent = Notification.objects.filter(
                    attendee=attendee,
                    event=event,
                    notification_type="Event Reminder",
                    status="Sent"
                ).exists()

                if already_sent:
                    skipped_count += 1
                    continue

                try:
                    result = send_event_reminder_email(attendee)

                    if result:
                        sent_count += 1
                        self.stdout.write(
                            self.style.SUCCESS(
                                f"Reminder sent to {attendee.email}"
                            )
                        )
                    else:
                        failed_count += 1

                except Exception as error:

                    failed_count += 1

                    self.stdout.write(
                        self.style.ERROR(
                            f"Failed for {attendee.email}: {error}"
                        )
                    )

        self.stdout.write(
            self.style.SUCCESS(
                f"Reminder process completed. "
                f"Sent: {sent_count}, "
                f"Skipped: {skipped_count}, "
                f"Failed: {failed_count}"
            )
        )