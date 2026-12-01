.PHONY: install dev-v1 dev-v2 build lint typecheck budget-v1 pages pages-preview clean help

SITES := v1 v2
# The Pages project path: https://<org>.github.io/lightwell-autonomous-remediation/<site>/
PAGES_BASE ?= /lightwell-autonomous-remediation

install: ## Install dependencies for both sites
	@for s in $(SITES); do (cd sites/$$s && npm install) || exit 1; done

dev-v1: ## v1 — the 5-minute submission page, on :5173
	cd sites/v1 && npx vite --port 5173 --strictPort

dev-v2: ## v2 — the dual-agent pipeline, long demo, on :5174
	cd sites/v2 && npx vite --port 5174 --strictPort

build: ## Type-check and build both sites into sites/<site>/dist
	@for s in $(SITES); do (cd sites/$$s && npm run build) || exit 1; done

lint: ## ESLint both sites
	@for s in $(SITES); do (cd sites/$$s && npm run lint) || exit 1; done

typecheck: ## Type-check both sites without emitting
	@for s in $(SITES); do (cd sites/$$s && npx tsc -b --noEmit) || exit 1; done

budget-v1: ## v1's autoplay budget — must come to 300s (v2 has none)
	$(MAKE) -C sites/v1 budget

pages: ## Build both sites as GitHub Pages would serve them, into _site/
	rm -rf _site && mkdir -p _site
	@for s in $(SITES); do \
	  (cd sites/$$s && npx tsc -b && npx vite build --base $(PAGES_BASE)/$$s/ --outDir ../../_site/$$s --emptyOutDir) || exit 1; \
	done
	cp pages/index.html _site/index.html

pages-preview: pages ## Serve _site/ under $(PAGES_BASE)/ on :4173, as Pages would
	@rm -rf /tmp/lightwell-pages && mkdir -p /tmp/lightwell-pages$(dir $(PAGES_BASE)) \
	  && ln -s $(CURDIR)/_site /tmp/lightwell-pages$(PAGES_BASE)
	@echo "http://localhost:4173$(PAGES_BASE)/"
	cd /tmp/lightwell-pages && python3 -m http.server 4173

clean: ## Remove build output (dependencies stay)
	rm -rf _site sites/v1/dist sites/v2/dist

help: ## Show this help
	@grep -E '^[a-zA-Z0-9_-]+:.*?## .*$$' $(MAKEFILE_LIST) | sort | awk 'BEGIN {FS = ":.*?## "}; {printf "\033[36m%-14s\033[0m %s\n", $$1, $$2}'
