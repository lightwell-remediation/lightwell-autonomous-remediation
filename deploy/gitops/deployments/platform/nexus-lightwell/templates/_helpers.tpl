{{- define "lightwell.labels" -}}
app.kubernetes.io/name: nexus-lightwell
app.kubernetes.io/instance: {{ .Release.Name }}
app.kubernetes.io/part-of: nexus
app.kubernetes.io/managed-by: {{ .Release.Service }}
{{- end -}}

{{/* Chart value wins. Otherwise keep what is already in the cluster. */}}
{{- define "lightwell.secretValue" -}}
{{- $existing := index . "existing" | default dict -}}
{{- $key := index . "key" -}}
{{- $fallback := index . "fallback" | default "" -}}
{{- if ne $fallback "" -}}
{{- $fallback -}}
{{- else if and (hasKey $existing "data") (hasKey $existing.data $key) -}}
{{- index $existing.data $key | b64dec -}}
{{- end -}}
{{- end -}}

{{- define "lightwell.configValue" -}}
{{- $existing := index . "existing" | default dict -}}
{{- $key := index . "key" -}}
{{- $fallback := index . "fallback" | default "" -}}
{{- if ne $fallback "" -}}
{{- $fallback -}}
{{- else if and (hasKey $existing "data") (hasKey $existing.data $key) -}}
{{- index $existing.data $key -}}
{{- end -}}
{{- end -}}
