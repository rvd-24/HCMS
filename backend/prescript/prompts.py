"""The text we send to the AI, kept in prompts.yaml so it can be edited apart from the code."""
from pathlib import Path

import yaml

PROMPTS: dict = yaml.safe_load((Path(__file__).parent / "prompts.yaml").read_text(encoding="utf-8"))
