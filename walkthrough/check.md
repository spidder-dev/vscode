# Mistakes, as you type

Misspell `count` in the counter:

```python
on_click=lambda: set_count(cuont + 1),
```

`cuont` is underlined a moment after you stop typing, before you save,
and the Problems panel says:

```text
`cuont` is not defined in this component
```

spidder checks the whole app, not only the file you are in: the file the
app starts from, and every file it imports. Fix it, and the line goes.
With spidder older than 0.14.0, it checks when you save instead.

Python's own type errors are Pylance's job; it shows them alongside.
