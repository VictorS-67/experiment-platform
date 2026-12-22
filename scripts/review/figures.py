"""The pictures of a review: screens of the app, as each visitor sees them.

``figures(words, runs)`` takes ``review.json`` and the files of ``runs/``, which ``measure.mjs`` wrote with
``--pictures``, and gives what ``figure.html`` draws. ``docs/agents/review-page.md`` lists the fields.
"""


def figures(words: dict, runs: dict) -> dict:
    screens = {example["id"]: example.get("screens", []) for example in words["examples"]}
    found = {}
    for example in words["examples"]:
        name = example["id"]
        shown = {option: run[name]["pictures"] for option, run in runs.items()}
        twin = example.get("twin")
        found[name] = {
            "pictures": shown["today"],
            "before": [shown["today"][p] for p in example.get("before_pictures", [])],
            "today": [shown["today"][p] for p in screens[name]],
            "right": [runs["today"][twin]["pictures"][p] for p in screens[twin]] if twin else [],
            "options": {option: [pictures[p] for p in screens[name]] for option, pictures in shown.items()},
        }
    return found
