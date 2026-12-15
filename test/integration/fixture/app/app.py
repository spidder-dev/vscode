from spidder import component, state, div, button
from parts.card import Card


@component
def Counter():
    count, set_count = state(0)
    return button(f"{count}", on_click=lambda: set_count(count + 1))


@component
def App():
    return div(Counter(), Card("hi"))
