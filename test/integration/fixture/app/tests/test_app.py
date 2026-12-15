from spidder.testing import click, render

from app import Counter


def test_starts_at_zero():
    screen = render(Counter())
    assert screen.find(role="button").text == "0"


def test_counts_to_two():
    screen = render(Counter())
    click(screen.find(role="button"))
    assert screen.find(role="button").text == "2"  # FAIL_HERE: one click is 1
