"""Build the Apple Shortcuts menu. Sign the result with the macOS Shortcuts CLI."""
from pathlib import Path
import plistlib
import sys
import uuid

PAGES = 'https://amirlatyipovrus.github.io/finance-summary/'
ENDPOINT = 'https://script.google.com/macros/s/AKfycbz5FrERK1ktBiCyZD8atwTg-MXQckvepkcTztvVtttFZ8b03Zqk5J8RjwT5j8i3A6qQ/exec'
def identifier():
    return str(uuid.uuid4()).upper()

def action(name, **parameters):
    return {'WFWorkflowActionIdentifier': 'is.workflow.actions.' + name,
            'WFWorkflowActionParameters': parameters}

def variable(identity, name):
    return {'Type': 'ActionOutput', 'OutputUUID': identity, 'OutputName': name}

def token(value):
    return {'Value': {'string': '\ufffc', 'attachmentsByRange': {'{0, 1}': value}},
            'WFSerializationType': 'WFTextTokenString'}

def attach(value):
    return {'Value': value, 'WFSerializationType': 'WFTextTokenAttachment'}

def body(fields):
    items = []
    for key, value in fields.items():
        items.append({'WFItemType': 0, 'WFKey': {'Value': {'string': key},
                      'WFSerializationType': 'WFTextTokenString'}, 'WFValue': token(value)})
    return {'Value': {'WFDictionaryFieldValueItems': items}, 'WFSerializationType': 'WFDictionaryFieldValue'}

menu, ask, key, response, result, conditional, category, retry, page = [identifier() for _ in range(9)]
record = 'Записать операцию'
summary = 'Открыть сводку'
fields = {'key': variable(key,'Text'), 'operation': variable(ask,'Provided Input')}
actions = [
    action('choosefrommenu', GroupingIdentifier=menu, WFControlFlowMode=0,
           WFMenuItems=[{'WFItemType':0,'WFMenuItemTitle':name} for name in (record,summary)]),
    action('choosefrommenu', GroupingIdentifier=menu, WFControlFlowMode=1, WFMenuItemTitle=record),
    action('ask', UUID=ask, WFAskActionPrompt='Введите трату: Пятёрочка, 500\nДля прихода: + Авито, 1200', WFInputType='Text'),
    action('gettext', UUID=key, WFTextActionText='ВСТАВЬТЕ_КЛЮЧ'),
    action('downloadurl', UUID=response, WFURL=ENDPOINT, WFHTTPMethod='POST', WFHTTPBodyType='JSON', WFJSONValues=body(fields)),
    action('gettext', UUID=result, WFTextActionText=token(variable(response,'Contents of URL'))),
    action('conditional', GroupingIdentifier=conditional, WFControlFlowMode=0, WFCondition=8,
           WFInput={'Type':'Variable','Variable':attach(variable(result,'Text'))},
           WFConditionalActionString='Укажите категорию из списка:'),
    action('ask', UUID=category, WFAskActionPrompt=token(variable(result,'Text')), WFInputType='Text'),
    action('downloadurl', UUID=retry, WFURL=ENDPOINT, WFHTTPMethod='POST', WFHTTPBodyType='JSON',
           WFJSONValues=body({**fields,'category':variable(category,'Provided Input')})),
    action('showresult', Text=token(variable(retry,'Contents of URL'))),
    action('conditional', GroupingIdentifier=conditional, WFControlFlowMode=1),
    action('showresult', Text=token(variable(result,'Text'))),
    action('conditional', GroupingIdentifier=conditional, WFControlFlowMode=2),
    action('choosefrommenu', GroupingIdentifier=menu, WFControlFlowMode=1, WFMenuItemTitle=summary),
    action('url', UUID=page, WFURLActionURL=PAGES),
    action('openurl', WFInput=attach(variable(page,'URL'))),
    action('choosefrommenu', GroupingIdentifier=menu, WFControlFlowMode=2),
]
workflow = {
    'WFWorkflowName': 'Финансы',
    'WFWorkflowClientVersion': '3036.0.4',
    'WFWorkflowMinimumClientVersion': 900,
    'WFWorkflowMinimumClientVersionString': '900',
    'WFWorkflowTypes': [],
    'WFWorkflowInputContentItemClasses': [],
    'WFWorkflowIcon': {'WFWorkflowIconStartColor':946986751,'WFWorkflowIconGlyphNumber':59511},
    'WFWorkflowImportQuestions': [
        {'ActionIndex':3,'ParameterKey':'WFTextActionText','Text':'Вставьте личный ключ действующей команды «Записать в финансы».','Category':'Parameter'},
    ],
    'WFWorkflowActions': actions,
}
Path(sys.argv[1]).write_bytes(plistlib.dumps(workflow, fmt=plistlib.FMT_BINARY))
