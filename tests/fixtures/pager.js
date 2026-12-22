// Injected after mock.html by scripts/pagination.mjs. Every row here is synthetic.
;(() => {
  const pages = [
    ['COMP1000', 'COMP1100', 'COMP1200', 'COMP1234'],
    ['COMP1234', 'COMP2000', 'COMP2100', 'COMP2345'],
    ['COMP3000', 'COMP3100', 'COMP3456'],
  ]
  const tab = document.createElement('div')
  tab.id = 'mainForm:basicSearchTab'
  stage.replaceWith(tab)
  tab.append(stage)
  const courses = [
    ['COMP1000', 'Introduction to Graphics', '101', 0, 'none'],
    ['COMP1100', 'Combinatorics', '111', 3],
    ['COMP1200', 'Web Design', '121', 5],
    ['COMP2000', 'Operating Systems', '201', 3, 'button'],
    ['COMP2100', 'Machine Learning', '211', 0],
    ['COMP3000', 'Embedded Systems', '301', 7, 'select'],
    ['COMP3100', 'Visual Computing', '311', 3, 'option'],
    ['COMP3456', 'Network Systems', '421', 9],
  ]
  const disabled = {}
  for (const [i, [code, title, group, seats, lock]] of courses.entries()) {
    disabled[code] = lock
    catalog[code] = {
      title,
      groups: [[String(i + 70), group, seats]],
      classes: [['LEC004', 'Tue', '14:00', '15:00']],
    }
  }
  // eStudent uses global 0-based row IDs, including on the final partial page.
  let next = 5000
  for (const page of pages.slice(0, 2)) {
    while (page.length < 20) {
      const code = 'COMP' + next++
      catalog[code] = { title: 'Unavailable elective', groups: [] }
      disabled[code] = 'none'
      page.splice(-1, 0, code)
    }
  }
  function seed(table, cells) {
    const row = field(table).tBodies[0].insertRow()
    for (const value of cells) row.insertCell().textContent = value
  }
  seed('selectedSubjectTable', ['', 'COMP1100', '3', '111', 'LEC004', 'Registered', 'Yes'])
  seed('waitListSubjectTable', ['', 'COMP1200', '3', '121', 'LEC004', '4'])

  const log = (window.pagerTest = { scenario: 'normal', queries: [], turns: [], opened: [] })
  function row(code, index) {
    const { title, groups } = catalog[code]
    const prefix = `mainForm:basicSearchTable:${index}:`
    const absent = disabled[code] === 'none'
    return `<tr>
      <td id="${prefix}j_id117">${code}</td><td>${title}</td><td>3</td>
      <td>${absent ? '' : `<select id="${prefix}basicSearchSubjectGroup_" ${disabled[code] === 'select' ? 'disabled' : ''}>${groupOptions(groups)}</select>`}</td>
      <td>${absent ? '' : `<input id="${prefix}basicSearchAddSubjectButton_" type="button" value="+" ${disabled[code] === 'button' ? 'disabled' : ''}>`}</td>
      <td>Yes</td>
    </tr>`
  }

  function renderPager(results, current) {
    const table = document.createElement('table')
    table.id = 'mainForm:j_id116_table'
    table.className = 'rich-datascr'
    const row = table.insertRow()
    function cell(label, target) {
      const td = row.insertCell()
      td.textContent = label
      const disabled = target === current || target < 1 || target > pages.length
      td.className = /^\d+$/.test(label)
        ? disabled
          ? 'rich-datascr-act'
          : 'rich-datascr-inact'
        : disabled
          ? 'rich-datascr-button rich-datascr-button-dsbld'
          : 'rich-datascr-button'
      if (!disabled) td.onclick = () => turn(target)
    }
    cell('««', 1)
    cell('«', current - 1)
    row.insertCell()
    pages.forEach((_, i) => cell(String(i + 1), i + 1))
    row.insertCell()
    cell('»', current + 1)
    cell('»»', pages.length)
    results.prepend(table)
  }

  function render(n, codes = pages[n - 1]) {
    const start = n > 0 ? (n - 1) * 20 : 0
    const results = document.getElementById('results')
    results.innerHTML = `<table id="mainForm:basicSearchTable">
      <thead><tr><th>Subject Code</th><th>Subject Title</th><th>Credit(s)</th>
        <th>Subject Group (Vacancies*)</th><th>Select Component</th><th>Waitlist available if no vacancy</th>
      </tr></thead>
      <tbody>${codes.map((code, i) => row(code, start + i)).join('')}</tbody>
    </table>`
    codes.forEach((code, i) => {
      const prefix = `basicSearchTable:${start + i}:`
      const select = field(prefix + 'basicSearchSubjectGroup_')
      if (!select) return
      if (disabled[code] === 'option') select.options[0].disabled = true
      field(prefix + 'basicSearchAddSubjectButton_').onclick = () => {
        log.opened.push([code, select.selectedOptions[0]?.text])
        componentsPage(code, select.value)
      }
    })
    if (n) renderPager(results, n)
  }

  function turn(n) {
    log.turns.push(n)
    const input = field('basicSearchSubjectCode')
    const results = document.getElementById('results')
    // Simulate a separate JSF busy redraw before the table is replaced.
    results.appendChild(document.createElement('span')).textContent = 'Loading…'
    setTimeout(() => {
      if (!results.isConnected) return
      if (log.scenario === 'queue') {
        document.body.insertAdjacentHTML('afterbegin', '<h2>You are in the queue</h2>')
        return
      }
      if (log.scenario === 'stale') {
        // A user edits Basic Search while an older page request is outstanding.
        input.value = 'BSE'
        input.dispatchEvent(new Event('input', { bubbles: true }))
      }
      render(n)
    }, 60)
  }

  document.addEventListener(
    'click',
    (event) => {
      if (event.target.id !== 'mainForm:basicSearchButton') return
      const code = field('basicSearchSubjectCode').value.trim().toUpperCase()
      log.queries.push(code)
      // Exact group lookups still use the same component screen as mock.html.
      if (code !== 'COMP' && !Object.hasOwn(catalog, code)) return
      event.stopImmediatePropagation()
      const results = document.getElementById('results')
      results.replaceChildren()
      setTimeout(() => {
        if (!results.isConnected) return
        if (code === 'COMP') render(1)
        else render(0, [code])
      }, 30)
    },
    true,
  )
})()
