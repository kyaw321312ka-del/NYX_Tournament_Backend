function parseDateOnly(value) {
    let dateOnly;

    if (value instanceof Date) {
        if (Number.isNaN(value.getTime())) {
            return null;
        }
        dateOnly = value.toISOString().slice(0, 10);
    } else if (typeof value === 'string') {
        dateOnly = value.slice(0, 10);
    } else {
        return null;
    }

    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateOnly);
    if (!match) {
        return null;
    }

    const [, yearText, monthText, dayText] = match;
    const year = Number(yearText);
    const month = Number(monthText);
    const day = Number(dayText);
    const parsedDate = new Date(Date.UTC(year, month - 1, day));

    if (
        parsedDate.getUTCFullYear() !== year
        || parsedDate.getUTCMonth() !== month - 1
        || parsedDate.getUTCDate() !== day
    ) {
        return null;
    }

    return { year, month, day };
}

function calculateAge(birthday, today = new Date()) {
    const birthDate = parseDateOnly(birthday);
    const currentDate = parseDateOnly(today);

    if (!birthDate || !currentDate) {
        return null;
    }

    let age = currentDate.year - birthDate.year;
    if (
        currentDate.month < birthDate.month
        || (
            currentDate.month === birthDate.month
            && currentDate.day < birthDate.day
        )
    ) {
        age--;
    }

    return age < 0 ? null : age;
}

module.exports = calculateAge;
