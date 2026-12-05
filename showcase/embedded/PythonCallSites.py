"""Query strings passed to the database APIs this extension recognises."""


def load_recent(cursor):
    cursor.execute("SELECT * FROM events ORDER BY created_at DESC LIMIT 100")
    cursor.executemany("INSERT INTO events (kind) VALUES (?)", [("open",)])
    return cursor.fetchall()


def load_with_sqlalchemy(session):
    from sqlalchemy import text

    return session.execute(text("SELECT id, email FROM accounts WHERE active = true"))


def load_with_django():
    from shop.models import Customer

    return Customer.objects.raw("SELECT id, email FROM shop_customer WHERE active = true")


def load_by_email(cursor, email):
    cursor.execute("SELECT id FROM accounts WHERE email = %s", (email,))
    return cursor.fetchone()


def load_by_name(cursor, name):
    cursor.execute("SELECT id FROM accounts WHERE name = :name", {"name": name})
    return cursor.fetchone()
