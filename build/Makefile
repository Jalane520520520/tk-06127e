# 一步点：一条命令验全部。只检查、不改文件、不发布。改格式用 make format。
.PHONY: check test coverage lint format-check format release-check
PY = *.py
export PYTHONDONTWRITEBYTECODE = 1

check: test coverage lint format-check release-check
	@echo "make check: all passed"

test:
	@for t in test_*.js; do node $$t || exit 1; done
	python3 test_init_order.py
	python3 test_patch_helper.py
	cd prototype && node test_blocked_send.js && python3 test_summarize_routes.py && python3 test_run_routes.py

# 整份脚本跑在假手机上（集成 + 功能测试），main.js 行覆盖低于 95% 就不过
coverage:
	node --test --experimental-test-coverage --test-coverage-include=main.js --test-coverage-include=panel_geometry.js --test-coverage-lines=95 --test-coverage-functions=95 test_integration.js test_functional.js

lint:
	node lint.js
	node lint.js prototype/*.js
	ruff check --no-cache --select E9,F,B $(PY) prototype/*.py

format-check:
	npx --no-install prettier --check 'test_*.js' lint.js fake_phone.js 'prototype/*.js'
	ruff format --no-cache --check $(PY) prototype/*.py

release-check:
	python3 check_release.py

format:
	npx --no-install prettier --write 'test_*.js' lint.js fake_phone.js 'prototype/*.js'
	ruff format --no-cache $(PY) prototype/*.py
