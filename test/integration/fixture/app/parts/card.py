from spidder import component, div
from badge import Badge


@component
def Card(title: str):
    return div(title)


@component
def Tag():
    return Badge("new")
