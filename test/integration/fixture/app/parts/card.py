from spidder import component, div


@component
def Card(title: str):
    return div(title)
