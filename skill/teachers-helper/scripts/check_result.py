#!/usr/bin/env python3
"""Checks a Teacher's Helper result file against the request it answers.

    python3 check_result.py REQUEST.json RESULT.json

Exit code 0: the app will take the result. 1: there are problems, listed one per line.
2: the check could not be done, for the reason given.

Uses only Python's own library and the two files. Changes nothing.
"""
import json
import math
import re
import sys

MAX_BYTES = 2_000_000  # The same limit as RESULT_MAX_BYTES in the app.
MAX_SHOWN = 50
ID = re.compile(r"[a-z0-9][a-z0-9-]{0,63}")  # Ids become file names.

# What JavaScript's trim() removes. The app trims every text before it counts it.
SPACES = "\t\n\v\f\r \u00a0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200a\u2028\u2029\u202f\u205f\u3000\ufeff"

NOTES_ONLY = {"$schema", "title", "description", "default", "examples"}


class CannotCheck(Exception):
    """The request asks for something this checker does not know."""


class NotJson(Exception):
    pass


def read_json(path, max_bytes=None):
    with open(path, "rb") as file:
        data = file.read() if max_bytes is None else file.read(max_bytes + 1)
    if max_bytes is not None and len(data) > max_bytes:
        raise NotJson(f"the file is too big. The most the app takes is {max_bytes:,} bytes")

    def no_repeats(pairs):
        found = {}
        for key, value in pairs:
            if key in found:
                raise NotJson(f"not good JSON: the key {json.dumps(key)} is there twice in one object")
            found[key] = value
        return found

    def no_constant(name):
        raise NotJson(f"not good JSON: {name} is not a JSON number")

    try:
        return json.loads(data.decode("utf-8"), object_pairs_hook=no_repeats, parse_constant=no_constant)
    except UnicodeDecodeError:
        raise NotJson("not good JSON: the file is not UTF-8 text") from None
    except RecursionError:
        raise NotJson("not good JSON for the app: it is nested far too deeply") from None
    except ValueError as error:
        raise NotJson(f"not good JSON: {error}. The file must hold one JSON object and nothing else") from None


def is_number(value):
    return isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value)


TYPES = {
    "object": lambda v: isinstance(v, dict),
    "array": lambda v: isinstance(v, list),
    "string": lambda v: isinstance(v, str),
    "number": is_number,
    "integer": lambda v: is_number(v) and v == int(v),
    "boolean": lambda v: isinstance(v, bool),
    "null": lambda v: v is None,
}


def same(a, b):
    """Equal as JSON, where true is not 1."""
    if isinstance(a, bool) or isinstance(b, bool):
        return a is b
    if isinstance(a, list) and isinstance(b, list):
        return len(a) == len(b) and all(map(same, a, b))
    if isinstance(a, dict) and isinstance(b, dict):
        return a.keys() == b.keys() and all(same(a[key], b[key]) for key in a)
    return a == b


def length(text):
    """Counted as the app counts, which trims first."""
    return len(text.strip(SPACES))


def show(value):
    text = json.dumps(value)
    return text if len(text) <= 60 else text[:57] + "..."


def kind_of(value):
    if value is None:
        return "null"
    return {dict: "an object", list: "a list", str: "text", bool: "true or false"}.get(type(value), "a number")


LIMITS = {
    # rule: (the values it is about, whether a value passes, what to say)
    "minLength": (TYPES["string"], lambda v, n: length(v) >= n, "must not be blank or shorter than {n} characters"),
    "maxLength": (TYPES["string"], lambda v, n: length(v) <= n, "is too long: the most is {n} characters"),
    "minItems": (TYPES["array"], lambda v, n: len(v) >= n, "needs at least {n} in the list"),
    "maxItems": (TYPES["array"], lambda v, n: len(v) <= n, "has too many in the list: the most is {n}"),
    "uniqueItems": (
        TYPES["array"],
        lambda v, n: not n or not any(same(a, b) for i, a in enumerate(v) for b in v[:i]),
        "has the same thing in the list twice",
    ),
    "minimum": (is_number, lambda v, n: v >= n, "must be at least {n}"),
    "maximum": (is_number, lambda v, n: v <= n, "must be at most {n}"),
    "exclusiveMinimum": (is_number, lambda v, n: v > n, "must be more than {n}"),
    "exclusiveMaximum": (is_number, lambda v, n: v < n, "must be less than {n}"),
}
KNOWN = {"type", "const", "enum", "anyOf", "oneOf", "properties", "required", "additionalProperties", "items"}


def check_schema(schema, where="outputSchema"):
    """Stops at a rule this checker would otherwise skip without a word."""
    if not isinstance(schema, dict):
        raise CannotCheck(f"{where} is not an object")
    for rule, value in schema.items():
        if rule not in KNOWN and rule not in LIMITS and rule not in NOTES_ONLY:
            raise CannotCheck(f"{where} uses the rule {show(rule)}, which this checker does not know")
        if rule == "type":
            names = value if isinstance(value, list) else [value]
            if not all(isinstance(name, str) and name in TYPES for name in names):
                raise CannotCheck(f"{where} has the type {show(value)}, which this checker does not know")
        if rule == "properties":
            for name, inner in value.items():
                check_schema(inner, f"{where}.{name}")
        if rule in ("anyOf", "oneOf"):
            for inner in value:
                check_schema(inner, where)
        if rule == "items" or (rule == "additionalProperties" and not isinstance(value, bool)):
            check_schema(value, f"{where}.{rule}")


def problems_in(value, schema, where):
    if "type" in schema:
        names = schema["type"] if isinstance(schema["type"], list) else [schema["type"]]
        if not any(TYPES[name](value) for name in names):
            return [f"{where}: must be {' or '.join(names)}, but is {kind_of(value)}"]
    found = []
    if "const" in schema and not same(value, schema["const"]):
        found.append(f"{where}: must be {show(schema['const'])}, but is {show(value)}")
    if "enum" in schema and not any(same(value, choice) for choice in schema["enum"]):
        choices = ", ".join(show(choice) for choice in schema["enum"])
        found.append(f"{where}: must be one of {choices}, but is {show(value)}")
    for rule, (applies, passes, words) in LIMITS.items():
        if rule in schema and applies(value) and not passes(value, schema[rule]):
            found.append(f"{where}: {words.format(n=schema[rule])}")
    for rule in ("anyOf", "oneOf"):
        if rule in schema:
            tries = [problems_in(value, inner, where) for inner in schema[rule]]
            fits = sum(not tried for tried in tries)
            if fits == 0:
                found.append(f"{where}: fits none of the {len(tries)} choices. The nearest one says:")
                found.extend(min(tries, key=len))
            elif fits > 1 and rule == "oneOf":
                found.append(f"{where}: fits more than one of the choices")
    if isinstance(value, dict):
        properties = schema.get("properties", {})
        others = schema.get("additionalProperties", True)
        for name in schema.get("required", []):
            if name not in value:
                found.append(f"{where}: {name} is missing")
        for name, inner in value.items():
            at = f"{where}.{name}" if name.isidentifier() else f"{where}[{show(name)}]"
            if name in properties:
                found.extend(problems_in(inner, properties[name], at))
            elif others is False:
                found.append(f"{at}: the app does not know this field. Take it out")
            elif isinstance(others, dict):
                found.extend(problems_in(inner, others, at))
    if isinstance(value, list) and "items" in schema:
        for i, inner in enumerate(value):
            found.extend(problems_in(inner, schema["items"], f"{where}[{i}]"))
    return found


def find(value, path, where):
    """The objects a rule's path leads to, with where each one is."""
    places = [(where, value)]
    for step in path.split(".") if path else []:
        name, each = (step[:-2], True) if step.endswith("[]") else (step, False)
        places = [(f"{at}.{name}", inner[name]) for at, inner in places]
        if each:
            places = [(f"{at}[{i}]", entry) for at, inner in places for i, entry in enumerate(inner)]
    return places


def broken_rules(output, rules, where):
    """Only for an output that already fits its schema, so every path is there."""
    found = []
    for rule in rules:
        for at, value in find(output, rule["path"], where):
            if rule["kind"] == "at-most":
                low, high = rule["low"], rule["high"]
                if value[low] > value[high]:
                    found.append(f"{at}: {low} cannot be more than {high}")
            else:
                columns = len(value[rule["columns"]])
                for i, row in enumerate(value[rule["rows"]]):
                    if len(row) != columns:
                        found.append(
                            f"{at}.{rule['rows']}[{i}]: has {len(row)} cells, but there are {columns} columns"
                        )
    return found


def text_schema(shortest, longest):
    return {"type": "string", "minLength": shortest, "maxLength": longest}


def envelope_schema(batch_id):
    def job(status, fields):
        properties = {"id": {"type": "string"}, "status": {"const": status}, **fields}
        return {
            "type": "object",
            "properties": properties,
            "required": list(properties),
            "additionalProperties": False,
        }

    return {
        "result": {
            "type": "object",
            "properties": {
                "format": {"const": "teachers-helper/result"},
                "version": {"const": 1},
                "batchId": {"const": batch_id},
                "jobs": {"type": "array"},
            },
            "required": ["format", "version", "batchId", "jobs"],
            "additionalProperties": False,
        },
        "done": job("done", {"note": text_schema(0, 2000), "output": {}}),
        "failed": job("failed", {"reason": text_schema(1, 2000)}),
    }


def check_request(request):
    if not isinstance(request, dict) or request.get("format") != "teachers-helper/request":
        raise CannotCheck("the first file is not a Teacher's Helper request")
    if not same(request.get("version"), 1):
        raise CannotCheck("the request comes from a newer version of the app than this skill")
    for name in [request["batchId"], *(job["id"] for job in request["jobs"])]:
        if not ID.fullmatch(name):
            raise CannotCheck(f"the id {show(name)} in the request is not one the app makes")
    for job in request["jobs"]:
        check_schema(job["outputSchema"])
        for rule in job["outputRules"]:
            if rule["kind"] not in ("at-most", "cell-per-column"):
                raise CannotCheck(f"outputRules uses {show(rule['kind'])}, which this checker does not know")


def check(request, result):
    schemas = envelope_schema(request["batchId"])
    found = problems_in(result, schemas["result"], "result")
    if not isinstance(result, dict) or not isinstance(result.get("jobs"), list):
        return found
    wanted = {job["id"]: job for job in request["jobs"]}
    seen = set()
    for i, answer in enumerate(result["jobs"]):
        where = f"jobs[{i}]"
        status = answer.get("status") if isinstance(answer, dict) else None
        if isinstance(answer, dict) and status not in ("done", "failed"):
            found.append(f'{where}.status: must be "done" or "failed"')
            continue
        found.extend(problems_in(answer, schemas["failed" if status == "failed" else "done"], where))
        job_id = answer.get("id") if isinstance(answer, dict) else None
        if not isinstance(job_id, str):
            continue
        if job_id in seen:
            found.append(f"{where}: the job {show(job_id)} is answered more than once")
        seen.add(job_id)
        if job_id not in wanted:
            found.append(f"{where}: the request has no job {show(job_id)}")
        elif status == "done" and "output" in answer:
            job = wanted[job_id]
            at = f"{where}.output"
            in_output = problems_in(answer["output"], job["outputSchema"], at)
            found.extend(in_output or broken_rules(answer["output"], job["outputRules"], at))
    for job_id in wanted:
        if job_id not in seen:
            found.append(f"jobs: the job {show(job_id)} is not answered")
    return found


def main(arguments):
    if len(arguments) != 2:
        print(__doc__)
        return 2
    try:
        request = read_json(arguments[0])
        check_request(request)
    except (CannotCheck, NotJson, OSError) as error:
        print(f"Could not check: {error}.")
        return 2
    except (KeyError, TypeError, AttributeError) as error:
        print(f"Could not check: the request file is damaged ({error!r}).")
        return 2
    try:
        result = read_json(arguments[1], MAX_BYTES)
    except OSError as error:
        print(f"Could not check: {error}.")
        return 2
    except NotJson as error:
        print(f"1 problem:\n- {error}.")
        return 1
    found = check(request, result)
    if found:
        print(f"{len(found)} problem{'' if len(found) == 1 else 's'}:")
        for problem in found[:MAX_SHOWN]:
            print(f"- {problem}")
        if len(found) > MAX_SHOWN:
            print(f"- and {len(found) - MAX_SHOWN} more")
        return 1
    print("OK. The app will take this result.")
    return 0


if __name__ == "__main__":
    for stream in (sys.stdout, sys.stderr):
        stream.reconfigure(errors="backslashreplace")
    sys.exit(main(sys.argv[1:]))
