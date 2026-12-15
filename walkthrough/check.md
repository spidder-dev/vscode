# Mistakes, as you save

Misspell `count` in the counter and save:

```python
on_click=lambda: set_count(cuont + 1),
```

`cuont` is underlined, and the Problems panel says:

```text
`cuont` is not defined in this component
```

spidder checks the whole app, not only the file you saved: the file the
app starts from, and every file it imports. Fix it and save, and the
line goes.

Python's own type errors are Pylance's job; it shows them alongside.
