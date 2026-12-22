# Recurring tasks

> Set tasks to repeat daily, weekly, monthly, or yearly, and know how the next occurrence is created.

Category: Plan ahead
Canonical URL: https://yotara.website/help/recurring-tasks

Recurring tasks repeat without you re-typing them: watering plants, invoicing monthly, or a weekly review.

## Set a repeat

Open the task, find the **Repeat** section, and pick a frequency:

- **Daily** — repeat every N days.
- **Weekdays** — Monday to Friday only.
- **Weekly** — repeat every N weeks, optionally choosing which weekdays it lands on.
- **Monthly** — repeat every N months.
- **Yearly** — repeat every N years.

For Daily, Weekly, Monthly, and Yearly, the repeat interval N can be between **1 and 30**, and you can also set an **End repeat** date.

## How the next occurrence is created

Completing a recurring task creates the next one automatically:

- The new task keeps the same title, description, priority, labels, project, section, and due time, with its due date advanced by the repeat rule.
- The task you completed stays in **Completed** as a record.
- Daily, weekday, and weekly-with-chosen-days repeats count forward from today. Plain weekly, monthly, and yearly repeats count forward from the task's due date, so completing late does not shift the schedule.
- Weekday repeats skip Saturdays and Sundays.
- Monthly and yearly repeats follow the calendar, so month-end dates land on the last day of shorter months (for example, January 31 advances to the end of February).
- The schedule stops if the next date would fall after **End repeat**. A series is also capped at 365 instances to keep the database from growing without bound.
- If you clear **Repeat** before completing the task, no next instance is created.

Recurring tasks show a small repeat indicator in task lists.

## Good to know

- A recurring task works best with a due date; without one, the next instance is scheduled from the day you complete it.
- Subtasks are not copied automatically to the next occurrence.
- Check [Reminders and notifications](/help/reminders-and-notifications) if you want a nudge when each occurrence comes due.

## Related guides

- [Capturing tasks](/help/capturing-tasks)
- [Reminders and notifications](/help/reminders-and-notifications)
- [Subtasks and notes](/help/subtasks-and-notes)
