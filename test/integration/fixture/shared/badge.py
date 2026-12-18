from spidder import component, span


@component
def Badge(text: str):
    return span(text)
