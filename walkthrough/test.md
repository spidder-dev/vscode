# Test it

The tests of the counter, in `tests/test_counter.py`:

```python
from spidder.testing import click, render

from components.counter import Counter


def test_starts_at_zero():
    screen = render(Counter())
    assert screen.has(text="0")


def test_counts_each_click():
    screen = render(Counter())
    button = screen.find(role="button", name="Click me")
    click(button)
    click(button)
    assert screen.find(text="2").tag == "p"
```

`render` puts the component on a page, in a real browser with no window.
`find` looks for what a person would see, `click` clicks it, and
`assert` checks what the page shows.

Click the ▶ beside a `def test_` to run it. To write a new one, type
`test` in a test file and pick the snippet.

They run in Chrome, Chromium, Edge or Firefox, whichever you have.

More: [spidder.in/docs/testing](https://spidder.in/docs/testing).
