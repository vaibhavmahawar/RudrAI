from app.graph.parser import parse_source

PY = '''
def top():
    helper()
    return 1

class Service:
    def run(self):
        self._private()
        top()

    def _private(self):
        pass

async def fetch():
    await top()
'''

TS = """
export function alpha(a: number): number {
  return beta(a);
}

const gamma = (x: string) => {
  return alpha(1);
};

class Widget {
  render() {
    return alpha(2);
  }

  _hidden() {
    return 0;
  }
}
"""


def test_detects_non_source_files_return_none() -> None:
    assert parse_source("README.md", "# hi") is None
    assert parse_source("data.json", "{}") is None


def test_python_functions_and_qualnames() -> None:
    parsed = parse_source("app/svc.py", PY)
    assert parsed is not None
    assert parsed.language == "python"
    quals = {fn.qualname for fn in parsed.functions}
    assert {"top", "Service.run", "Service._private", "fetch"} <= quals


def test_python_visibility_and_calls() -> None:
    parsed = parse_source("app/svc.py", PY)
    assert parsed is not None
    by_qual = {fn.qualname: fn for fn in parsed.functions}
    assert by_qual["Service._private"].visibility == "private"
    assert by_qual["Service.run"].visibility == "public"
    assert "helper" in by_qual["top"].calls
    assert "_private" in by_qual["Service.run"].calls


def test_typescript_functions_methods_and_calls() -> None:
    parsed = parse_source("src/widget.ts", TS)
    assert parsed is not None
    assert parsed.language == "typescript"
    quals = {fn.qualname for fn in parsed.functions}
    assert {"alpha", "gamma", "Widget.render", "Widget._hidden"} <= quals
    by_qual = {fn.qualname: fn for fn in parsed.functions}
    assert by_qual["alpha"].visibility == "public"  # exported
    assert "beta" in by_qual["alpha"].calls
    assert "alpha" in by_qual["Widget.render"].calls


def test_javascript_language_label() -> None:
    parsed = parse_source("src/util.js", "function u() { return 1; }")
    assert parsed is not None
    assert parsed.language == "javascript"
    assert parsed.functions[0].name == "u"
